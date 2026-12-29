# Even: Architecture

Status as of 26 Oct 2026. This file records **why** the system is built the way it is: the decisions in force, the rules the code must keep, the open risks and the rejected options. When a decision changes, edit it here and note the date.

- How the parts fit together and how data flows: [HLD.md](HLD.md).
- Modules, interfaces, the full schema and the algorithms: [LLD.md](LLD.md).

## 1. Product summary

Even is a personal health app, Android first (Samsung S23), with a web app. It reads the owner's Garmin data from the Garmin Connect Personal API, stores it locally and encrypted on the phone, shows daily screens and trends, keeps manual logs, and lets the owner ask Claude questions about their own data.

- **Phase 1 (now):** phone only. Everything is local.
- **Phase 2 (started 28 Oct 2026, for 0.4):** server with Postgres, sync between devices, and a web app. The environment is in place (section 6); the phone does not sync yet.

## 2. Decisions (phase 1)

| Area | Decision | Status |
|---|---|---|
| Language | TypeScript everywhere. No Rust. | Decided |
| UI | React + Vite | Decided |
| Mobile shell | Capacitor 8, Android ([phases.md](phases.md)) | Decided; iOS parked 28 Oct 2026, removed 29 Dec 2026 |
| Local database | SQLite via `@capacitor-community/sqlite`, encrypted with SQLCipher | Built 25 Oct 2026 |
| Query layer | Typed raw SQL behind a 3-method `SqlDriver` interface, Zod at untrusted edges (backup files). Drizzle rejected, see risk 4 | Decided 25 Oct 2026 |
| Data source | Garmin Connect **Personal API**, read directly with the owner's personal API key, behind the `Source` interface (section 4b). Full history from the Garmin account export (section 4c). Replaced freddy. Apple Health (source `apple_health`, iPhone only) was built 27 Oct 2026 and removed with the iPhone app 29 Dec 2026, as it never ran on a phone | Built 26 Oct 2026 |
| Transport to Garmin | Capacitor native HTTP on the phone (not subject to WebView CORS); the web app goes through the sync server's relay (section 6c) | Built 26 Oct 2026; web 30 Oct 2026 |
| Apple Health / Health Connect | Not read. Garmin is the only wearable source | Decided 26 Oct 2026 |
| Claude integration | Claude's own apps call Even's tools through the health connector on the sync server, on the owner's Claude plan (section 5, decision 31 Oct 2026); reads with per-class consent and a disclosure log; changes go through the same functions the screens use, are logged and undoable; changing or deleting needs its own consent (decision 22 Nov 2026). The in-app chat (official SDK over native HTTP with the owner's key) went with 2.0 and its engine on 29 Dec 2026 | Core built 25-26 Oct 2026; connector 31 Oct 2026; connector only since 2.0 (23 Dec 2026) |
| Secrets | The Garmin personal API key and the sync session in the Android Keystore (IndexedDB, sealed with a non-extractable browser key, on the web) via `@aparajita/capacitor-secure-storage`. The DB passphrase is random per install, in the SQLite plugin's own secure store. Secrets are never written to SQLite, so they are never in a backup | Built 25 Oct 2026 |
| Backups | Android auto-backup and device transfer disabled (`scripts/android-harden.mjs`). Manual export/restore, encrypted with a password | Built 25 Oct 2026 |
| Account | The Even account (invite, email and password) is the user; the phone's optional Google sign-in was removed on 29 Dec 2026 (nothing used it). Before: optional Google sign-in (Android Credential Manager via `@capgo/capacitor-social-login`, no Firebase). One owner per install: the first account to sign in owns the phone's data. See section 5b | Built 26 Oct 2026; needs the Google Cloud setup |
| Capacitor config | `capacitor.config.json`, not `.ts`: the Capacitor CLI compiles a `.ts` config with the TypeScript JS API, which TypeScript 7 no longer ships | 25 Oct 2026 |
| Native projects | `android/` is generated (`npx cap add`) and git-ignored. Anything we change in it is a script (`scripts/android-harden.mjs`) | 25 Oct 2026 |
| Builds and CI | Docker is the standard way to test and build (`Dockerfile`: Node from `.nvmrc`, Temurin 21, Android SDK 36, digests and checksum pinned); CI runs the same image. Development and the emulator stay native, because an emulator cannot run in Docker on Windows (docs/dev-setup.md section 4). PRs only test; merging `develop` into `master` builds the signed release, checks it on an emulator, tags `v<version>` and publishes the APK as a GitHub release (section 6 of dev-setup.md) | 27 Oct 2026 |

### Why these choices

- **TypeScript, no Rust:** a solo project at personal scale (a few million rows a year). One language, and the official Anthropic and MCP SDKs are first-class in TypeScript.
- **Capacitor, not a PWA:** the only copy of offline data must not live in browser storage that can be evicted. Capacitor gives native SQLite with encryption, native HTTP, and later background tasks and push.
- **Garmin's Personal API, not a hub:** until Oct 2026 Garmin's API was partner-gated, so the app started on freddy (a hub with a 7-day free window). Garmin's free Personal API gives the owner's own data directly, with full history, no third party in between and no plan limits. HealthKit and Health Connect would need native code and are not needed for a Garmin owner.
- **Raw SQL, not an ORM:** the schema is small and SQLite-specific (partial indexes, views, upserts). Plain SQL behind `SqlDriver` runs unchanged on the phone, in Node tests and in scripts.

## 3. Rules the code must keep

Schema (so phase 2 is cheap):
- Primary keys: UUIDv7 as text. Never auto-increment. Exceptions are natural-key tables (`sync_state`, `app_settings`, `metric_catalog`).
- Timestamps: UTC epoch milliseconds, plus an `offset_min` column (minutes east of UTC at that moment).
- Rows that belong to a calendar day also store `local_day` (YYYY-MM-DD in the zone in force for that row), so screens filter by day without timezone maths in SQL.
- Every user-authored table has `updated_at`, `deleted_at` (soft delete) and `origin_device_id`.
- Health samples carry `source`, `device`, `external_id`, unique on (source, device, metric, external_id), so re-syncs are idempotent.
- Migrations are numbered SQL files (`src/db/migrations/0001_name.sql`), applied at startup in order, tracked in `PRAGMA user_version`, one transaction each.
- No semicolons inside SQL comments in migration files: the Android plugin splits scripts on `";\n"`. `*.sql` files are pinned to LF line endings (`.gitattributes`) for the same reason.
- Every new table must be added to `BACKUP_TABLES` (`src/domain/backup/backup.ts`). A test fails otherwise.

Data:
- The same Garmin reading can be stored by several sources (`garmin`, `freddy`, `apple_health`, `garmin_export`; `apple_health` only in migration 0012, from the removed iPhone app). Screens read `daily_metric_values`, which shows one per metric and day, in the order garmin, freddy, apple_health, garmin_export (migration 0012); the workouts list keeps the same order per day. Never add sources together.
- **Apple Health** (iPhone only, 27 Oct 2026) read through `@capgo/capacitor-health`. **Removed 29 Dec 2026** with the iPhone app, which never ran on a phone; migration 0012 keeps `apple_health` in the source order, as shipped migrations never change.
- How a metric's day is aggregated comes from `classifyMetric` (`DAILY_AGG_OVERRIDES` where the name rule is wrong, for example the max training effect of a day with two workouts). A new override needs a migration line too; a test checks the two lists match.
- Keep the source label (for example "Garmin Forerunner 245") when showing Garmin data (Garmin's attribution rule).

Code structure (26 Oct 2026):
- Layers: `apps/<target>/` -> `shell/` -> `screens/<name>/` -> `domain/<name>/`, `ui/`, `platform/` -> `db/` -> `core/`. A target never imports another target, and `domain/` imports no screen, UI or platform code. Only `platform/` imports Capacitor plugins at runtime, and no logic reaches one even indirectly. Platform pieces are passed in as parameters. `tests/architecture.test.ts` enforces this. Details: [LLD section 1](LLD.md#1-repository-layout).
- One feature, two folders: its logic and SQL in `domain/<name>/`, its screens in `screens/<name>/`. Shared code moves down a layer, never sideways into another feature's internals.
- **Decision 28 Oct 2026: targets diverge above a shared core.** The Android app and the web app will grow apart, so each has its own entry in `apps/<target>/`, and what it needs on its own goes there: its start, later its own shell or its own copy of a screen. Shared by every target and never forked: `domain/`, `db/` (schema, migrations), the backup format, the sync wire format, metric names and sources, `core/`. The Vite mode picks the target (`--mode web` for the web app); `scripts/android-harden.mjs` stops a web build from going into the APK. Plan: [phases.md](phases.md).
- Writes that touch several rows go through `withTransaction` (`src/db/tx.ts`).
- **Server code (30 Oct 2026):** relative imports in the files the Vercel function loads (`api/index.ts` and what it reaches in `server/` and `src/core/`) name the `.js` file (`./pg.js`, `../src/core/log.js`). Vercel compiles each file on its own and Node loads it as ESM, which resolves no extensions; Vite and tsx map `.js` to the `.ts` file. No TypeScript parameter properties there either (Node's type stripping rejects them). `tests/vercelFunction.test.ts` loads the function as Vercel does.

Quality gates (**decision 29 Dec 2026**, the owner's ask: every PR must meet them; `npm run health`, and CI's `Checks` workflow, required to merge):
- **Coverage:** the tests run at least 80% of the lines, branches and functions of `src/`, `server/` and `api/` together, and at least 80% of the lines a PR adds or changes (`scripts/coverage.mjs`). A file no test loads counts as not covered at all. Screens are tested in happy-dom with the demo month of invented data (`tests/dom.ts`), the sync server in process.
- **No import cycles** at runtime, **no export** nothing else uses (code or test), **no `any`** and no switched-off type checks, and the 7 lint opt-outs only go down (`tests/architecture.test.ts`).
- **File length:** at most 500 lines; the 11 files already longer are capped at their length on 29 Dec 2026 and may only shrink.
- **Start-up budget:** what `index.html` loads before Today, gzipped: at most 390 KB for Android and 420 KB for the web (187.6 and 203.3 KB on 29 Dec 2026; doubled the same day at the owner's ask, for room to grow; `scripts/bundle-budget.mjs`, `npm run budget`). Raise one only on purpose, in the PR that needs it.

Logging (26 Oct 2026):
- Use `createLogger(scope)` from `src/core/log.ts`, never `console.*` in `src/`. Default level `info` in the built app, `debug` in development; changeable in Settings > Debug logs and stored in `app_settings` (`log.level`).
- Log what happened, not the data: ids, counts, kinds, durations, statuses. Never health values, food or recipe names, notes, chat text, URLs or keys. The logger redacts secret-looking fields as a backstop and `tests/logging.test.ts` checks real flows.
- **Decision 31 Oct 2026:** every log record is also written to the encrypted local database (`log_records`, migration 0017) as it is logged, so a crash or a closed app loses nothing; the newest 5,000 are kept. Device-local: never synced, never in a backup, never sent to the server. Settings > Debug logs moved under *Admin* and is shown to admin accounts only (the last answer from the server is remembered per account, so it opens offline). Logs are only shared when the owner exports or copies them.

Privacy and security:
- Secrets only in the Keystore/Keychain. Never in SQLite, logs, error messages or the repo.
- Error messages from the network layer never contain a URL, key or token.
- The phone only reads from Garmin. Health data leaves the phone only to Claude, with recorded consent and a disclosure log, and in backups kept in the owner's Even account, sealed on the device (decision 29 Dec 2026 below); before that, also in backup files the owner shares.
- Cloud sync (phase 2) sends rows **sealed on the phone** (AES-256-GCM with a key the server never has, section 6). The server sees table names, opaque row keys, updated_at and ciphertext; nothing it stores is readable health data. Any server feature that needs plaintext (search, the MCP server) is a new decision here first. So far: the web app's Garmin calls pass through in plain form, never stored (section 6c), and the health connector opens an owner's rows in memory for a live grant the owner made (section 5, decision 31 Oct 2026).

## 4. Open risks and spikes

1. **[SUPERSEDED 26 Oct 2026] Can a third-party phone app read from freddy?** Yes (MCP endpoint, and a REST API on the Pro plan), and the app did so from 25 to 26 Oct 2026. Garmin's Personal API (section 4b) made freddy unnecessary, and its code was removed.
2. **[HIGH, mitigated] The phone holds the only copy of user-authored data** (notes, goals, manual logs, chats, settings).
   - Built 25 Oct 2026: encrypted manual backup covering every table (format in [LLD.md section 9](LLD.md#9-backup-and-restore)). Restore is a merge in one transaction.
   - Still open: backups are not automatic; the owner has to remember to export. Phase 2 sync removes the problem.
   - Synced Garmin data is no longer at risk: Garmin keeps the history and the next sync reads every day since the cursor.
3. **[MEDIUM] The Garmin Personal API is new** (opened in Oct 2026) and its documentation is not always right (section 4b lists what differs). Keep the `Source` interface swappable, keep `scripts/garmin-probe.ts` to check endpoints quickly, and treat an endpoint failing for lack of access (HTTP 403/404) as a warning, not a failed sync.
4. **[RESOLVED 25 Oct 2026] Drizzle with Capacitor SQLite: rejected.** `sqlite-proxy` maps rows by position, but the plugin returns objects keyed by column name. Single-table queries work, but a join that selects two `id` columns silently puts values in the wrong fields (a spike, `scripts/drizzle-spike.ts`, showed it; removed 29 Dec 2026 with drizzle-orm). Making it safe means aliasing every joined column by hand, which defeats the point. Decision: typed raw SQL. The plugin quirks the driver handles are listed in [LLD.md section 3](LLD.md#3-database-access).
5. **[LOW] Android background sync is unreliable** (Doze, battery optimisation). Main path: sync on app open, when the app comes back to the front after an hour, and with the header sync button. A local notification reminds the owner 3 days after the last successful sync (then daily), which usually means the Garmin key expired; it can be switched off in Settings. Nothing is lost by syncing late. Periodic background sync is a bonus for later.
6. **[MEDIUM] The Garmin personal API key expires** on a date the owner picks when making it (30 days to 1 year), and Garmin shows it only once. When it expires, syncs fail with a message that says so, a notice in Today's bell and the 3-day reminder appear, and the owner pastes a new key in Settings → Connections. Not built yet: a reminder before the expiry date.
7. **[MEDIUM, mostly answered 27 Oct 2026] Not yet run on the phone.** On a Galaxy S23-shaped Android 16 emulator the debug build passes `npm run test:device`: the encrypted database opens and migrates (the file has no SQLite header), the Garmin sync works over native HTTP, data survives a restart. That run found that scheduling the sync reminder opened Android's *Alarms & reminders* screen after every sync (fixed: the reminder asks for an inexact alarm). Still to check on the phone: One UI specifics (battery optimisation), backup share and restore.

## 4b. Decision 26 Oct 2026: read Garmin directly through the Garmin Connect Personal API

Garmin opened a free, read-only Personal API for the owner's own data in Oct 2026. It replaces freddy (25-26 Oct 2026, through freddy's MCP endpoint on the FREE plan: 7 days of history, 1 source, text-only tools).
- **Key and token:** the owner makes a personal API key in Garmin Connect on the web (Settings → Personal API Key). The app trades it for an access token (`POST personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token`, header `Authorization: ApiKey <key>`), valid about 24 h, with no refresh token. Data calls send `Authorization: Bearer <token>`. The token is kept in memory and renewed 5 minutes before it expires, or once after a 401.
- **What is read** (`src/domain/sync/garmin.ts`): profile settings (time zone), daily summaries, sleep, HRV, weight and activities, per 28-day chunk from the cursor (30 days back on the first sync), activities paged 99 at a time. Metric names are the export importer's (and freddy's), so one series per metric across sources.
- **Seen with a real key, different from Garmin's OpenAPI document** (26 Oct 2026): the token comes back as `text/plain`, and asking for JSON gets HTTP 406. `weight/all` always answers HTTP 400, so `weight/range?includeAll=true` is used. Weight is in grams although documented as kilograms. Sleep may lack `avgHeartRate` (`averageSpO2HRSleep` is used instead) and `sleepScores`. HRV can come back empty. Timestamps are epoch milliseconds, not strings.
- **Checked against the export** (26 Oct 2026, real data): of 902 metric-days stored by both, 0 are shown twice, and the values agree on nearly every metric. That comparison found that the export's activity calories are kilojoules (fixed, migration 0009). Daily minimum and maximum heart rate differ slightly: the API documents them as 2-minute averages.
- **Transport:** Capacitor native HTTP on the phone (no WebView CORS). The browser build uses `fetch`, which Garmin may block.
- **Terms:** for personal use. Revisit before any public release.
- **Real sync from a PC** (`npm run sync:garmin`, 26 Oct 2026): 939 readings, 40 metrics, 30 days; a second sync adds no rows.

## 4c. Garmin history import (26 Oct 2026)

The Personal API sync reads 30 days on its first run, so the long history comes from Garmin's own account export (Garmin Connect → Account → Data Management → Export Your Data, a ZIP by email). Since 27 Oct 2026 the owner imports the ZIP on the phone, in Settings → Connections → Garmin history: the importer (`fflate`) runs in the WebView, unpacks only the JSON files it reads, and upserts in one transaction, so importing the same ZIP twice changes nothing. It reads the daily summaries, sleep, weigh-ins, VO2 max and fitness age, and activities. For a ZIP too big for the phone (over 1 GB), `npm run import:garmin` on the PC does the same and writes an **encrypted backup file** to restore on the phone (Settings → Privacy & data → Restore); restore merges, so nothing on the phone is lost or duplicated.

- **Own source:** `garmin_export`, with the same metric names as the Personal API sync (`daily_steps`, `sleep_deepSleepDurationInSeconds`, `pulseOx_avgSpo2InPercent`, ...), so history and recent days are one series per metric. On a day both have a metric, it is the same watch reading twice: `daily_metric_values` shows the sync's only (migrations 0008 and 0009). Both rows stay in `health_samples`; nothing is summed or lost.
- **Units** were checked against a real export: activity distance and elevation in centimetres, durations in milliseconds, activity calories in kilojoules (found 26 Oct 2026 by comparing with the API, fixed in the importer and migration 0009), weight in grams. Garmin's "no data" markers (-1, -2, null) are dropped, and the profile weight (`USER_SETTING`) is not taken as a weigh-in.
- **Privacy:** activity names, places and coordinates, profile images, routes and social data are not imported. The app and the script show counts and date ranges only.
- **Why a backup file rather than an import screen:** it reuses the tested restore path, and keeps an 80 MB ZIP off the phone. The parser (`src/domain/import/`, `fflate`) also runs in the WebView, so an in-app import can come later.
- First run (26 Oct 2026): 1,281 days, 1,231 nights, 45 weigh-ins, 690 VO2 max values and 245 activities from 2018 to 2026, 41,650 readings in 48 metrics. The backup is 1.4 MB.

## 5. Claude integration (phase 1)

Core built 25 Oct 2026 (`src/domain/claude/`); the Chat tab (`ui/ChatScreen.tsx`) 26 Oct 2026, removed in 2.0 (23 Dec 2026). **29 Dec 2026:** the engine that ran the chat (`engine.ts`, the SDK client, attachments, `npm run chat`) is removed too; what stays is what the health connector uses: the read and write tools, consent, the disclosure log and the action log. Details in [LLD.md section 9b](LLD.md#9b-claude-tools-the-health-connector).

- **Decision 31 Oct 2026: the health connector, Claude on the owner's Claude plan.** Besides the Chat tab, the owner can add Even to Claude's own apps (claude.ai, the Claude apps) as a custom connector at `<server>/mcp/health`, so questions run on their Claude subscription instead of an API key. A subscription's OAuth token used inside Even was rejected: Anthropic allows it only in Claude's own apps and Claude Code, and it would mean posing as their client. Claude's apps call the server, not the phone, so this is the first server feature that reads health data: for a live grant only, the server opens the owner's sealed rows into an in-memory copy of the app's database and runs the Chat tab's tools on it. The sign-in page sends only the two sync keys (never the account data key), kept sealed with the tokens only Claude holds; consents, the disclosure log and undo are the phone's. Relaying each call to an online device was rejected: the phone is asleep in a pocket most of the time. Details in [users.md section 10](users.md#10-the-health-connector-decided-31-oct-2026). The Chat tab and its API key stay.
- The app calls the Anthropic API directly with the owner's own key, kept in the Keystore (acceptable for personal use; not for a public release).
- **Decision 26 Oct 2026: connect with a verified API key; no "Sign in with Claude".** The Claude API authenticates with API keys, Workload Identity Federation (servers, CI) or App Attest (registered iOS/macOS apps, 1-hour tokens, no key on the device). There is no OAuth sign-in a third-party Android app can use, and a Claude.ai subscription does not cover API use: usage is billed to a Claude Console workspace. The interactive `ant auth login` OAuth is for development on your own machine, and reusing Anthropic's own client for it inside this app would impersonate their client. So the app's "Connect Claude" flow (`src/domain/claude/connect.ts`) opens the Console key page, takes the pasted key, verifies it with a free `GET /v1/models/claude-haiku-5-5` before saving it, shows it as connected with its last 4 characters, and flags "needs attention" when a later request is rejected (revoked or expired key). Later: App Attest for the iPhone build (no key at all), and a server with Workload Identity Federation in phase 2.
- **Decision 28 Oct 2026 (0.3.0): the model is `claude-haiku-5-5`**, replacing `claude-opus-5-5`. About 40 times cheaper per token ($0.10 / $0.50 per million input / output tokens for prompts up to 100K tokens), and good at tool use, which is most of what this chat does. Effort set explicitly to `medium` (Haiku 5.5's default, set so an upstream change does not move cost silently): `low` skips lookups and checks in long tool loops such as meal prep plans; `high` spends more thinking on questions that rarely need it. Thinking at the model default (adaptive). No server-side refusal fallback: Haiku 5.5 has none, so a refusal comes back as status `refusal`. Conversations started on Opus continue on Haiku; their Opus thinking blocks are dropped by the API (unbilled) and the cache is rebuilt once.
- **Context snapshot (0.3.0):** the first message of every chat carries an `[App]` snapshot of the owner's data, made from the same aggregate tools (`list_metrics`, `get_profile`, `list_goals`, today's `nutrition_summary`, the last 7 days of `workout_summary`, `meal_prep_stock`; `src/domain/claude/context.ts`). It replaces the 2 to 4 lookup rounds each chat used to open with, each of which re-sent the whole prompt; later questions read it from the cached prefix. Only aggregates, so it needs no consent beyond `claude.aggregates`, and it is logged in `ai_disclosures` like any tool result.
- **SDK (until 29 Dec 2026, removed with the engine):** the official `@anthropic-ai/sdk`, given our native-HTTP `fetch` (`CapacitorHttp`), so there is no WebView CORS question. Non-streaming, because native HTTP reads the whole reply at once.
- **Tools** are SQL over the local database. Only their results leave the phone. Each tool declares a data class: `aggregate` (summaries: `list_metrics`, `metric_summary`, `compare_periods`, `nutrition_summary`, `manual_summary`, `list_goals`, `workout_summary`, `grocery_spending`, ...), `raw` (`daily_series`, `list_food_entries`, `list_workouts`), `note` (`day_notes`).
- **Consent (GDPR, special-category data):** one consent per class (`claude.aggregates`, `claude.raw_series`, `claude.notes`; `claude.photos` and `claude.files` went with the chat's attachments on 29 Dec 2026), stored as history in `consents` with a policy version. No aggregates consent means nothing is sent at all. A tool whose class has no consent is not run; Claude gets an error telling it to answer without that data.
- Every tool result sent is logged in `ai_disclosures` (class, one-line summary, exact payload, size) for the "what was sent to Claude" panel.
- **History is append-only and stored verbatim** (`chat_messages.content_json`), thinking and fallback blocks included, so replays keep thinking blocks valid and the prompt cache warm. Prompt caching: fixed tool list and system text first, date block after, automatic cache breakpoint.
- Chat needs network; the rest of the app works offline.
- Present output as insights, not diagnosis (in the system prompt).

**Decision 26 Oct 2026: the chat is an agent that can change data, under the owner's control.** It logs meals (also estimated from a photo), logs saved meals and meal prep portions, saves favourites (with the chat photo), creates meal prep recipes, puts ingredients on the shopping list, records cooked batches, and logs drinks, measurements, day notes and goals. It writes through the same functions as the Food and Meal prep screens (`food.ts`, `mealPrep.ts`, `shopping.ts`), so its entries behave exactly like the owner's. The limits are enforced in code, not only described in the prompt:
- **Additive only.** New rows, or more of an open shopping-list line. It cannot edit or delete anything, set the calorie target, or touch settings, consents, keys, sync or backups.
- **Every change is confirmed** by the owner against the exact lines to be saved. Without a confirmation handler every change is declined.
- **Every proposal is logged** (`agent_actions`) and each saved one can be **undone** with the app's own undo for that kind of row (an eaten prep portion goes back into stock, a merged shopping quantity goes back to what it was). Undo checks every effect's table first.
- **Hard input limits:** logs only from 60 days back to today, plausible ranges for calories, macros, portions and volumes, capped counts and text lengths.
- **Photos** (until 29 Dec 2026, with the chat) needed their own consent (`claude.photos`), came from the app's downscaling picker, and each one sent was logged. Through the connector a photo stays in Claude's app; only what Claude logs reaches Even.
- **Files (0.3.0, removed with the chat on 29 Dec 2026):** PDFs (up to 5 MB) and text files (CSV, TXT, JSON, up to 300,000 characters), at most 3 per message, go as `document` blocks under their own consent (`claude.files`); each one sent is logged (`file` class, name and size). They are stored with the chat, like photos, and so re-sent with every later question of that conversation.
- **Dictation (0.3.0):** speech to text in the chat box, through the phone's own recognizer (`@capgo/capacitor-speech-recognition`, `src/platform/speech.ts`; the Web Speech API in the browser build). The audio never reaches Claude or the app's storage: the owner sees and edits the text, and sends it like a typed message. **Removed 29 Dec 2026** with the Coach chat's other leftovers: the plugin, its Android query and the iOS microphone and speech texts are gone, so the app no longer asks for the microphone.
- **Prompt injection** (text in photos, notes, food names) is contained by the rules above: the worst an injected instruction can do is propose a change the owner sees and must confirm.
- **Health guardrails** in the prompt: no very-low-calorie or unsafe plans, allergens cannot be guaranteed, estimates come with their assumptions.

The one edit allowed (26 Oct 2026): filling a missing kcal or price on a drink type, because the owner usually learns those from the chat ("a Mahou costs 1.20"); it never overwrites a value and undo blanks it again.

Why additive-only with confirmation rather than full editing: wrong numbers in a health log are worse than a missing entry, and an undo per action keeps every mistake one tap from fixed. Editing and deleting stay on the app's own screens.

**Decision 22 Nov 2026 (the owner asked for it): the health connector, and only the connector, may also change and delete food entries, drink entries and saved drink types** (`src/domain/claude/editActions.ts`: `update_food_entry`, `delete_food_entries`, `update_drink_entry`, `delete_drink_entries`, `update_drink_type`, `delete_drink_type`, plus the read tool `list_drink_entries`). The additive-only rule above still holds for the Chat tab, and for everything else the connector can reach (saved meals, recipes, shopping, journal, goals). Why this is acceptable: it has its own consent (`claude.connector_edits`, off by default, switched off with the connector), the owner still approves each call, every call is logged in `agent_actions` with the old values, and undo puts them back (an edit restores the old columns, a delete clears `deleted_at`), refusing when the row changed after the action so the owner's own later edit is never overwritten. Deletes are the app's soft deletes. A meal prep portion cannot be deleted this way (its stock move belongs to the Stock screen), and a null field in an update means "leave as it is", so a value cannot be cleared by Claude. Saved meals stay out because their photo makes an exact undo hard.

## 5b. Account: Google sign-in (decided 26 Oct 2026)

**Changed 28 Oct 2026:** the sync account is the user ([users.md section 6](users.md#6-decided-28-oct-2026)). Google links to it, and backups of a connected device belong to it. What follows still holds for a phone that never connects.

**What it is for:** knowing whose data this is. The phone's data gets an owner (Google's stable account id), so phase 2 sync can key everything by that account and a backup cannot be restored into another person's data. It is **not** a lock: the data is protected on the phone by SQLCipher with a Keystore key whether or not anyone is signed in (a biometric lock would be the tool for that).

**Decisions (by the owner):**
- **One owner per install.** The first Google account that signs in owns the phone's data, including everything already stored. A different account is told whose data this is and nothing changes. Releasing ownership (confirmed in the UI) lets the next account bind; the data stays.
- **Optional.** The app works offline without an account, as before. Signing out ends the local session but keeps the binding.

**How:**
- Android Credential Manager through `@capgo/capacitor-social-login` (Capacitor 8, no Firebase). It returns an ID token; the app checks its claims (issuer `accounts.google.com`, audience = our Web client id, expiry, subject) and stores only identity facts in the `account` table: subject, email, whether Google verified it, name, times. **No token is stored.** The signature is not checked on the phone: the token arrives from the OS over the native bridge and only labels ownership. Any server that trusts it (phase 2) must verify the signature.
- Logs never contain the email or the account id.
- Backups include the `account` row; restore refuses a backup whose owner is a different account (message names its email), and on a phone with no owner the restore brings its owner along.

**Setup the owner does once (Google Cloud Console):** a project; the OAuth consent screen (Testing mode, add your own Google account as a test user; scopes `email`, `profile`); a **Web application** OAuth client, whose id goes in `.env` as `VITE_GOOGLE_WEB_CLIENT_ID` (public, not a secret); an **Android** OAuth client for package `app.health.personal` with the SHA-1 of the signing key (debug key from Android Studio, Gradle `signingReport`; later also the release / Play App Signing key). Credential Manager needs the **Web** client id in the app; using the Android one is the usual cause of "Developer console is not set up correctly".

## 6. Phase 2: server, sync, web

**Built 28 Oct 2026 (the environment, PR for 0.4):**

| Area | Decision |
|---|---|
| Server | Hono + TypeScript in `server/`, one app (`server/app.ts`) run two ways: the `sync` Docker container (`server/node.ts`) and a Vercel function (`api/index.ts`, every API path rewritten to it by `vercel.json`). Postgres through postgres.js, `prepare: false` for Neon's pooler. No SQLite on the server |
| Hosting, free only | **Vercel Hobby** (free, personal non-commercial use: this app) for the web build and the sync function; **Neon free** (0.5 GB, Postgres 17) through Vercel's Neon integration, which sets `DATABASE_URL`. Vercel caps a request body at 4.5 MB, so a push stays under 4 MB (`MAX_PUSH_BYTES`) |
| Local environment | `docker-compose.yml`: `db` (Postgres 17, as Neon), `sync` (the one container for phone sync), `web` (the web build). Ports on 127.0.0.1 only. dev-setup.md section 4b |
| Server schema | `server/migrations/`, numbered like the phone's and applied by `npm run sync:migrate`, at container start, and in the Vercel build (never on a request). Two tables: `devices` (token hash only) and `sync_rows` (newest sealed copy per owner, table and row key, with a server sequence number) |
| Sync protocol | `src/core/syncWire.ts`. Push: rows changed since this install's cursor per table ((`updated_at`, `rowid`) order, so equal timestamps at a page edge are not lost); the server keeps a row only when its `updated_at` is newer (last write wins). Pull: everything after the sequence number this install has read, newest first (`/v1/pull/newest`, 2026-10-31), so the latest days show before older history; a catch-up keeps its place in the `pull.head` and `pull.low` cursors and moves `pull` only once it reaches it. `/v1/pull` (oldest first) stays for older servers and the health connector. A per-owner advisory lock makes sequence numbers commit in order, so a pull never skips a late commit. Pulled rows merge with the backup restore's `mergeRows` (natural keys, newer `updated_at` wins), parents before children within a page, with foreign keys off while a page merges (a child can arrive pages before its parent). Order of a sync (`src/shell/App.tsx`): synced settings both ways, the pull, Garmin, then push and pull; the screens reload after each stored page, at most every 1.5 s. A profile or photo change is pushed at once, on its own |
| Encryption | One 32-byte sync secret per owner gives, through HKDF, an HMAC key (row key = HMAC of table and natural key, the same on every device) and an AES-256-GCM key (the row, with table and row key as additional data, so blobs cannot be swapped) |
| Auth | Per-device bearer tokens (`npm run sync:device`), only their SHA-256 on the server, revocable |
| Synced tables | `SYNC_TABLES`: the backed-up tables minus this install's own (`sync_state`, `sync_runs`, `cloud_sync_cursors`). Of `app_settings` only `profile` and `profile.photo` (`SYNCED_SETTINGS`, migration 0018, 2026-10-31), so the web app has the owner's name and profile; a pulled row with another key is skipped. The phone's cursors (migration 0016) are `deviceLocal` in `BACKUP_TABLES`: never in a backup |
| Tests | `tests/cloudSync.test.ts`: two phone databases (node:sqlite, the real migrations) through the real Hono app on **PGlite** (Postgres in WebAssembly), so `npm test` needs no Docker. `npm run test:sync`: the same round trip against the running containers (CI job *Sync environment*) or a Vercel deployment |

**Users, devices, friends and the order of work for 0.4:** [users.md](users.md).

**Built 28 Oct 2026 (users, PR #53):** accounts from invites, the recovery passphrase, pairing codes, device management, friends and shares per kind, the Sync & devices and Friends screens on phone and web, and the web app with its own database in the browser (sql.js, sealed in IndexedDB, one tab at a time). Push now reads an outbox the triggers of migration 0016 fill, not `updated_at` (clock skew cannot hide an edit); rows up to 3.5 MB (a full food photo) sync, bigger ones stay on the device; a row that will not open or merge is set aside instead of stopping the sync. Details in [users.md](users.md).

**Deployed with 0.4 (Oct 2026)** on Vercel and Neon. Fixes since: 0.4.1, the function loads as ESM (`.js` on relative imports); 0.4.2, one function at `/api` with the original path in `__path` (Vercel matched `api/[[...route]].ts` for one path segment only, so `/v1/*` answered 404), a server address typed without `https://`, one sync at a time on the device (a second one failed with "Already in transaction"), and Sync now showing the cloud error.

**Open:** Google sign-in on the web (linking works on the phone and the server; the web button needs the Web client id and its origin in Google Cloud); a QR scanner for pairing codes (typed for now); rows over 3.5 MB (chat PDFs) need object storage; rotating the account data key after a lost device.

### 6c. Decision 30 Oct 2026: the web app reaches Garmin through the sync server

The owner wants Garmin to connect and sync from the web app too, not only after the phone syncs. Garmin's Personal API sends no CORS headers (a preflight from the web app's origin gets no `Access-Control-Allow-Origin`, checked 30 Oct 2026), so a browser cannot read its answers; the phone avoids this with native HTTP. Chosen by the owner over keeping Garmin on the phone only:

- `/v1/garmin/*` on the sync server (`server/garminRelay.ts`) passes the browser's Garmin calls on to Garmin. Behind the device check like the rest of `/v1`; only the calls `GarminApi` makes (`garminRelayAllowed` in `src/core/garminRelay.ts`, shared by both sides), only GET and the token POST.
- The browser sends its device token in `Authorization` and the Garmin key or Garmin token in `x-garmin-authorization`. The key itself stays in the browser's sealed store.
- **The exception to section 3:** for these calls only, the Garmin key, the short-lived Garmin token and Garmin's answers (the owner's health readings) pass through the server in plain form, in memory. Nothing is stored; the log has the service, the status and the time only. What the web app writes from them syncs sealed, as before. Any other plaintext path through the server is still a new decision.
- Answers the relay passed on carry `x-garmin-relayed`, so a refusal by the server itself (an expired sign-in) never reads as a rejected Garmin key.
- The phone is unchanged: native HTTP, straight to Garmin.
- **The function runs in Paris (`cdg1`, `regions` in `vercel.json`, 30 Oct 2026).** From Vercel's default `iad1` (Washington) Garmin answered the token request with HTTP 404, where the same request from Spain gets an answer; the Personal API looks EU-only. Paris also sits next to the Neon database (London, `eu-west-2`): before, every sync request crossed the Atlantic twice.

**Still parked:**

- **Sync at scale:** if multi-device editing becomes real, adopt PowerSync (syncs Postgres to client SQLite with a local-write upload queue). Verify its licensing and self-hosting terms first.
- **Web:** React build using SQLite WASM, filled by the same pull.
- **Postgres details:** plain Postgres with partitioned time-series tables. TimescaleDB only if needed. `pg_dump` backups to encrypted storage.

### 6d. Decision 8 Nov 2026: UI v2 from the design handoff

(Its seven sections, Coach and Quick add were replaced by 2.0, section 6f; the units, the first run and the themes carried over.)

The owner handed over a new design (the Even boards and an addendum: start-up screens, colour per section, navigation, old to new screen mapping). Chosen by the owner:

- Seven sections (Today, Food and drinks, Meal prep, Activity, Journal, Coach, You), each with its own colour; the old Alcohol tab is Drinks inside Food and drinks, Settings is You.
- First run on the phone asks for the Garmin key and the account (freddy is no longer offered there); Unlock is deferred.
- Light matches the boards; dark is derived from the same tokens. The owner can force either in Settings > About.
- The login and pairing behaviour of the web gate stays as built; the boards' QR screens were a reference for its look only.
- Quick add takes food and drinks only, never a weight (the owner, 8 Nov 2026). It parses on the device: nothing in it leaves the device, so it needs no consent or disclosure row. Sending what it could not read to Coach is the owner's tap, and goes through the chat's consent like any message. **Removed 29 Dec 2026:** 2.0 has no Add sheet, so nothing showed it.
- Height and weight units are a profile setting (synced with the profile); data stays in cm and kg.
- The health connector's instructions and the chat prompt name the new places (Settings > Connections, Settings > Privacy and data) and report the owner's units.

Not done from the boards yet: a "Delete everything" action in Privacy and data (it needs its own design for the encrypted database and the keys), and the measurement form in Journal still logs each measurement in its own unit.

### 6e. Decision 6 Dec 2026: UX top five

(The tab bar, the links in You and the sections named here were replaced by 2.0, section 6f; Last night first, the calorie wording and the Activity numbers carried over.)

The owner approved five changes from the UX audit of 6 Dec 2026, which compared Even with Garmin, Oura and WHOOP. Chosen by the owner:

- **Last night first.** Today leads with a "Last night" card until the first meal of the day is logged. One sentence puts sleep, Body Battery and resting heart rate against the 7-day average, with their three tiles under it. Later in the day the tile row stays where it was.
- **Calorie wording.** The ring's caption reads "kcal left of <target>". The energy row says "Deficit vs burned" or "Excess vs burned", because burned is the watch's figure and not the target the ring counts down from.
- **Tab bar.** The phone's bar holds Today, Food, Add, a fourth button, and Coach. The fourth button is Activity or Meal prep, chosen by the owner in Settings > About ("Tab bar"). Activity is the default. The choice is stored per device in `localStorage` (`even.tabSlot`, `ui/tabSlot.ts`), like the theme: a display choice, no data.
- **Links in You.** On the phone, You lists the sections the bar leaves out: Journal, and whichever of Activity or Meal prep is not in the bar. On the web, You lists none of them, because the side menu has every section.
- **Activity numbers.** Each watch number on Activity is a button. It opens a 30-day bar chart of that number and one sentence on where the day sits against the owner's usual range: the middle half (25th to 75th percentile) of the earlier days in the 30-day window. A usual range needs at least 7 days; with fewer, the sentence says there are not enough days yet. It is worked out on the device from the days already synced, so nothing is sent.

### 6f. Decision 23 Dec 2026: the 2.0 redesign

The owner picked a new design on the design canvas (23 Dec 2026), then the web's own layouts on a computer, story by story (2.2 to 2.5, 24 Dec 2026):

- **Three tabs on the phone: Today, Food and Meal prep.** Today's photo opens Activities and weight, with How I feel as its third tab since 29 Dec 2026 (the owner's ask); its gear opens Settings, which holds Profile, Targets, Friends, Connections, Sync and devices, Privacy and data, About, and Admin for an admin account. The web app's side menu shows every section, with layouts of their own on a computer (`useDesk`: in the web frame, wide enough, in a window from 64rem); the phone keeps its layout on any screen.
- **No Coach chat and no Journal.** Claude is the health connector only (section 5); check-ins are How I feel (mood and energy), measurements are weight under Activities and weight. Their tables stay, so old rows sync and restore.
- **Hanken Grotesk** and the 2.0 kit (`src/ui/kit.tsx`, `src/ui/desk.tsx`), with the same palette rules.
- Every range is Today, 7 days, 4 weeks or Year; 7 days and 4 weeks end on today (2.10.1); a finger along a line chart picks a point (2.4.0).
- **29 Dec 2026, clean-up (2.10.2, 2.10.3):** what 2.0 left unused went from the code (the chat engine and SDK, Quick add, the dev gallery, the plan before 2.0), and so did the iPhone target and Apple Health, which never ran on a phone.

### 6g. Decision 29 Dec 2026: backups in the account only, without a password

The owner asked for backups to go only to their Even account and to need no password. A backup is still the encrypted backup file (LLD section 9), now sealed with a secret derived from the account data key (`accountBackupSecret`, an HMAC under the ADK): only the account's devices hold the ADK, so the server keeps bytes it cannot open, and any device of the account restores without typing. There is no file to save or restore any more, and no backup password to set. A backup made before keeps its old backup password: the one an older version saved on the phone is tried, and only if that fails is it asked for.

Trade-off, accepted by the owner: the account's password is now the only way back. Losing every device and the password loses the backups too, where a separate backup password used to be a second way in.

### 6h. Decision 29 Dec 2026: the account's email and password live in Profile

Change email and Change password are Profile's Account rows; Log out and Delete account sit side by side under them (Delete asks for the email first). Sync and devices keeps the sync status, an Add a device button above the devices, and the devices. Changing the email needs the current password, proved as a sign-in (`PUT /v1/me/email`, rate limited the same way); the keys are not tied to the email, so nothing is sealed again. The admin tools come with the health connector for an admin account (users.md section 9), so Claude needs one connector.

## 7. Rejected options and why

| Option | Reason rejected |
|---|---|
| Rust core (Tauri / UniFFI) | Not needed at this scale; slower for a solo developer. React is the better UI layer. |
| Drizzle ORM | Positional row mapping breaks on the plugin's object rows (risk 4). |
| freddy (health data hub, MCP) | Used 25-26 Oct 2026. Replaced by the Garmin Personal API: no third party, full history, no 7-day window or 1-source limit, JSON instead of text. |
| Direct HealthKit / Health Connect plugins | Native code for data a Garmin owner already has in Garmin Connect. |
| Garmin Health API (partner program) | Partner-gated. The Personal API covers the owner's own data. |
| Unofficial Garmin scrapers | Fragile, risk of account bans, poor base for a health product. |
| PWA as the mobile shell | Browser storage eviction risk for the only offline copy. |
| SQLite on the server | Two SQL dialects to maintain. Postgres everywhere on the server. |
| CRDTs | Overkill for append-only health data plus small user tables. |
| Neon Realtime | Neon Postgres only; no SQLite client. |

## 8. Open question for the owner

**Answered by 2.0 (23 Dec 2026):** the screens opened every day are Today, Food and Meal prep, the phone's three tabs (section 6f). The question as it was asked: Which 2-3 screens will be opened every day (for example today's sleep and recovery, a weekly trend, a food and alcohol log, a Claude chat)? The schema already covers all of these, so the answer decides what to build next, not what to store. Also still unanswered: which differentiator justifies the app, given that Claude plus a health-data connector already lets you ask questions about your data (candidates: own long-term history, dashboards, derived metrics, manual logs, proactive alerts).

## 9. Next steps

The larger steps per target (Android, the web app) are in [phases.md](phases.md).

1. **Run on the real S23**: USB debugging on, then `npm run test:device -- --install android/app/build/outputs/apk/debug/app-debug.apk --fresh` (the same 11 checks as on the emulator), and backup export/share/restore by hand.
2. Try the health connector from Claude on the phone (consent, approvals, the entries in Food).
3. Remind the owner before the Garmin key expires (risk 6): ask for the expiry date with the key.
4. Read the Garmin data the sync does not map yet: VO2 max and fitness age, nutrition and hydration logs, floors, respiration.
