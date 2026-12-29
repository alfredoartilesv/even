# Even: High-Level Design (HLD)

Status as of 26 Oct 2026, phase 1. This document shows the system as a whole: its context, its main components, how data flows between them, and the security and quality properties it is built to have. The reasons behind each choice are in [architecture.md](architecture.md); module-level detail is in [LLD.md](LLD.md).

## 1. Goals and scope

**Goals (phase 1)**
- Mirror the owner's Garmin data, read from the Garmin Connect Personal API, into a local, encrypted database on their phone, with the full history from the Garmin account export.
- Show daily values and trends, and record what wearables do not capture: food, alcohol, manual measurements, daily notes, goals.
- Later in phase 1: let the owner ask Claude about their data, with consent and a record of what was sent.

**Non-goals (phase 1)**
- No server, no account, no multi-user support. (Phase 2, built for 0.4, adds a sync server, accounts and the web app: section 9.)
- No HealthKit or Health Connect integration. Garmin is the only wearable source.
- No medical diagnosis.

**Constraints**
- One developer, personal scale (a few million rows a year at most).
- Garmin Personal API: read-only, pull-only, for the owner's own data. The personal API key expires on a date the owner picks (30 days to 1 year) and must then be replaced.
- Health data is GDPR special-category data.

## 2. System context

```mermaid
flowchart LR
  owner([Owner])
  subgraph phone[Owner's phone]
    app[Even<br/>Capacitor + React]
    db[(Encrypted SQLite<br/>SQLCipher)]
    ks[[Keystore]]
  end
  garmin[Garmin Connect]
  server[Sync server<br/>health connector]
  claude[Claude's apps<br/>claude.ai, the Claude app]

  owner -- uses --> app
  app --- db
  app --- ks
  app -- "Personal API over HTTPS (read only)" --> garmin
  owner -. "export ZIP, imported on the PC" .-> app
  app -- "sealed rows" --> server
  claude -- "MCP tools, with consent" --> server
```

| External system | Role | Direction | Data |
|---|---|---|---|
| Garmin Connect Personal API | Single source of wearable data | App reads | JSON: daily summaries, sleep, HRV, weight, activities. Key -> 24 h token, then GET per date range |
| Garmin account export | Full history, once | Owner downloads, PC script imports | ZIP of JSON files, turned into an encrypted backup to restore on the phone |
| Claude's apps (the health connector) | The owner asks Claude about their data and has it log meals, drinks, meal prep and the rest; Claude calls Even's tools on the sync server, on the owner's Claude plan | Claude reads and writes through the server | Tool results only, per kind of data the owner allowed (summaries, detailed records, notes), each logged |
| Sync server (phase 2, Vercel + Neon) | Keeps the account's rows, sealed on the device, so the phone and the web app hold the same data; accounts, devices, friends, admins | App sends and receives | Ciphertext per row with table name, opaque row key and `updated_at`; never readable health data ([architecture.md section 6](architecture.md#6-phase-2-server-sync-web)) |

## 3. Components

```mermaid
flowchart TB
  subgraph ui[UI layer - React]
    appShell[App shell<br/>App.tsx]
    dash[Today, Food, Meal prep<br/>Activities, How I feel]
    settings[Settings screen]
  end
  subgraph core[Core - plain TypeScript, no Capacitor imports]
    sync[Sync orchestrator<br/>runSync]
    source[GarminSource<br/>endpoint mapping]
    api[Garmin API client<br/>GarminApi]
    backup[Backup / restore]
    repo[Data access<br/>samples, catalog, settings, queries]
    migrate[Migration runner]
    secretsApi[Secrets API<br/>SecretStore]
    chat[Claude tools<br/>consent, logged writes]
  end
  subgraph platform[Platform adapters - Capacitor]
    driver[SqlDriver on<br/>capacitor-community/sqlite]
    nativeHttp[Native HTTP<br/>CapacitorHttp]
    secure[Secure storage<br/>Keystore, IndexedDB on the web]
    files[Filesystem + Share]
  end

  appShell --> dash & settings
  appShell --> sync
  dash --> repo
  settings --> backup & secretsApi & repo
  sync --> source --> api --> nativeHttp
  sync --> repo
  backup --> repo
  repo --> driver
  migrate --> driver
  secretsApi --> secure
  settings --> files
  chat --> repo
  mcp[Health connector<br/>server/healthMcp.ts] -- "Claude's apps" --> chat
```

The Claude tools run on the sync server, for a live grant of the health connector, on an in-memory copy of the owner's rows (architecture.md section 5); the app holds the consents and the disclosure log. Since 2.0 there is no chat inside the app.

| Component | Responsibility | Main files |
|---|---|---|
| App shell | Opens the DB, runs migrations, syncs on launch and on resume, shows the sections: Today, Food and Meal prep (the phone's tab bar since 2.0), Activities, weight and How I feel (one page) and Settings (opened from Today; all in the web app's side menu) | `src/shell/App.tsx`, `src/shell/tabs.ts`, `src/apps/android/TabBar.tsx`, `src/apps/web/SideNav.tsx`, `src/platform/openDatabase.ts` |
| Today | A greeting with the profile picture (opens Activities and weight), the sync button and the bell; Today, 7 days, 4 weeks or Year: the balance ring (eaten, burned, left), macros, drinks against the weekly limit, tonight's meal prep portion, the day's meals, how you feel, the shopping list, and the watch's lines (steps, sleep, Body Battery, resting heart rate) against the usual; on a computer as cards | `src/screens/today/`, `src/domain/dashboard/` |
| Food | The same ranges for food and drinks: the day's meals, Eat again with starred meals, adding food, drinks with favourites and the weekly limit, the year by month | `src/screens/food/`, `src/domain/food/`, `src/domain/alcohol/` |
| Meal prep | The plan, stock (thawing, about to go off), recipes, shopping lists, supermarket spending | `src/screens/mealprep/`, `src/domain/mealprep/` |
| Activities and weight | Workouts by sport and month on a log distance axis, weight and its trend, goals | `src/screens/me/`, `src/domain/me/` |
| How I feel | Mood and energy 1 to 5 with a note, a month at a time | `src/screens/feel/`, `src/domain/journal/` |
| UI kit and palette | Shared components (charts, figures, controls, `PageHeader`, `Segmented`, `Icon`, the desk cards) and the one color palette (`palette.css`), checked by tests. Screens: `docs/screens/index.html` | `src/ui/` |
| Settings | A menu in three groups (You, Data, App), plus Admin for an admin account. *Profile*: picture, name, body, units, and the Google account on a phone that never connected. *Targets*: calories, protein, steps, drinks and the other goals, with how the last 4 weeks went. *Friends*: shares per kind. *Connections*: Garmin (key, reminder, the export ZIP) and the Claude connector. *Sync and devices*: account, devices, pairing, passphrase. *Privacy and data*: what Claude may see, what was sent, backup and restore. *About*: version and build. *Admin*: invites and *Debug logs* | `src/screens/settings/`, `src/domain/settings/` |
| Debug logs (Settings > Admin, admin accounts only) | log level, the stored records of this and earlier runs, export as a Markdown report for Claude (file or text), clear | `src/domain/logs/` |
| Sync orchestrator | One sync of one source: fetch, store, move the cursor, log the attempt | `src/domain/sync/runSync.ts` |
| GarminSource | Decides the date window (30 days on the first sync, then from the cursor), reads each endpoint in 28-day chunks, maps the JSON to samples with the export's metric names | `src/domain/sync/garmin.ts` |
| Garmin API client | Trades the personal API key for a token (cached, renewed before expiry or on a 401), GETs JSON, no secrets in errors | `src/domain/sync/garmin.ts` (`GarminApi`) |
| Native HTTP adapter | `fetch` look-alike over `CapacitorHttp` | `src/platform/nativeFetch.ts` |
| Data access | Per feature: samples, catalog, day queries, food, meal prep, shopping, spending, journal. Shared: settings, transactions | `src/domain/*/*.ts`, `src/db/settings.ts`, `src/db/tx.ts` |
| Migration runner | Applies numbered SQL files, versioned in `PRAGMA user_version` | `src/db/migrate.ts`, `src/db/migrations/` |
| Logging | Scoped, levelled logger; console and an in-memory buffer; secrets redacted; level stored in settings | `src/core/log.ts`, `src/shell/logging.ts`, `src/domain/settings/logLevel.ts` |
| SqlDriver (Capacitor) | Adapts the SQLite plugin to a 3-method interface and hides its quirks | `src/platform/sqlite.ts` |
| Backup | Export every table to an encrypted file; restore by merging | `src/domain/backup/` |
| Secrets | Garmin personal API key and the sync session (old freddy URL and key are deleted on start; a Claude API key an older version saved can be removed in Settings > Connections) | `src/domain/settings/` |
| Alcohol counter | Drink types with price and kcal, drink log, totals in kcal and money, expected weight without alcohol | `src/domain/alcohol/` |
| Cloud sync (phase 2) | Push the outbox and pull newer rows, sealed with the account's key; sign-up, sign-in, pairing, friends; one sync at a time | `src/domain/cloudsync/`, `src/screens/cloudsync/` |
| Sync server (phase 2) | Hono app on Postgres: accounts, devices, sealed rows, friends, admin, the admin MCP server behind OAuth 2.1. Runs in the `sync` container and as the Vercel function `api/index.ts` | `server/`, `api/` |
| Web app (phase 2) | The shared shell behind a connect gate and a side menu; sql.js in memory, sealed in IndexedDB, kept 30 days without use or only for the tab on a shared computer | `src/apps/web/`, `src/platform/webDatabase.ts`, `src/platform/idb.ts` |
| Claude tools | What the health connector runs: read tools with consent per data class, write and edit tools (through `food.ts`, `mealPrep.ts`, `shopping.ts`, `alcohol.ts`) with undo, the disclosure log and the action log | `src/domain/claude/` |

**Code layout:** `apps/<target>/` (one entry per target: Android, web), `shell/` (the app frame they share for now), `screens/<name>/` (shared screens), `domain/<name>/` (logic and data access per feature, shared by every target), `ui/`, `platform/` (every Capacitor adapter), `db/`, `core/` (pure helpers). See [LLD section 1](LLD.md#1-repository-layout) and the rules in [architecture.md section 3](architecture.md#3-rules-the-code-must-keep).

**Design principle:** everything in "Core" depends only on interfaces (`SqlDriver`, `Source`, `SecretStore`, a `fetch` function). Only the platform adapters import Capacitor. That is why the whole core runs in Node tests and in PC scripts (`scripts/garmin-sync.ts`) without a phone.

## 4. Main flows

### 4.1 App start

```mermaid
sequenceDiagram
  participant UI as App shell
  participant Open as openDatabase
  participant SQL as SQLite plugin
  participant M as migrate
  UI->>Open: openDatabase()
  Open->>SQL: secret stored? if not, store a random passphrase
  Open->>SQL: create or reuse connection (encrypted, mode "secret")
  Open->>SQL: open
  Open->>M: migrate(db, migrations)
  M->>SQL: PRAGMA user_version, then each pending file in its own transaction
  Open-->>UI: db ready
  UI->>UI: remove old freddy secrets, auto sync if a Garmin key exists
```

The browser build (`npm run dev`) stops at the first step: the local database exists only in the native app.

### 4.2 Sync

```mermaid
sequenceDiagram
  participant UI as App (launch, resume, sync button)
  participant S as runSync
  participant F as GarminSource
  participant H as GarminApi
  participant G as Garmin Personal API
  participant DB as SQLite
  UI->>S: runSync(db, source)
  S->>DB: load cursor, insert sync_runs (running)
  S->>F: fetchSince(cursor)
  H->>G: POST token (ApiKey), once per ~24 h
  G-->>H: access token (plain text)
  F->>H: profile settings (time zone)
  loop each 28-day chunk from start to today
    F->>H: daily summaries, sleep, HRV, weight
    H->>G: GET (Bearer token)
    G-->>H: JSON
  end
  F->>H: activities (paged, 99 per page)
  H-->>F: JSON
  F-->>S: samples, catalog, next cursor (yesterday), warnings
  S->>DB: upsert samples (one transaction), upsert catalog, save cursor
  S->>DB: sync_runs = ok (or error, cursor unchanged)
  S-->>UI: outcome
```

Key properties:
- **Idempotent:** samples are keyed by (source, device, metric, external_id), so re-reading a day updates rows in place.
- **Self-healing window:** the next cursor is yesterday, because today (and sometimes yesterday) are incomplete when read.
- **No history window:** Garmin keeps the history, so a sync after a long pause reads every day since the cursor. An endpoint the key may not read (HTTP 403 or 404) becomes a warning; any other failure stops the sync and keeps the cursor.
- **One value per day:** the export and the sync store the same readings under their own sources; `daily_metric_values` shows the Personal API first, then freddy rows from before 26 Oct 2026, then the export (migration 0009).
- **Never throws to the UI:** failures are stored in `sync_runs` and `sync_state.last_error`; concurrent triggers share one run.

### 4.3 Backup and restore

```mermaid
flowchart LR
  subgraph export[Export]
    t[All tables] --> j[JSON] --> z[gzip] --> e[AES-256-GCM<br/>key from the account data key] --> f[backup] --> sh[the Even account]
  end
  subgraph restore[Restore]
    f2[a backup in the account] --> d[decrypt + verify] --> u[gunzip + validate] --> m[merge into DB<br/>one transaction,<br/>newest updated_at wins]
  end
```

### 4.4 Claude agent

Since 2.0 Claude reaches the data only through the health connector (`server/healthMcp.ts`): the owner asks in Claude's own apps, and Claude calls Even's tools. Example: the owner sends Claude a photo of lunch and asks to log it.

```mermaid
sequenceDiagram
  participant C as Claude (claude.ai, the Claude app)
  participant M as Health connector (server/healthMcp.ts)
  participant DB as The owner's rows
  C->>M: get_context, then log_food (2 entries, portions, kcal, macros)
  M->>DB: connector on? consent for this kind of change?
  M->>M: validate (dates, limits) and describe the change
  M->>C: the owner approves the call in Claude
  M->>DB: logFood (same as the Food screen), mark created_by assistant, log the action
  M-->>C: saved, with the entry ids
  DB-->>DB: synced to the phone, where the entries show in Food like any other
```

Reads work the same way without the confirmation: each read tool needs the consent for its data class (summaries, detailed records, notes), and every result sent is logged in `ai_disclosures`. A tool without consent is not run, and Claude is told to answer without it. Only tool results leave the owner's data, never the database.

The agent writes through the same functions as the Food and Meal prep screens, so its entries, recipes, batches and shopping lines behave like the owner's. What it can change is limited in code: adding by default, changing or deleting only with its own permission, hard input limits, the owner's approval in Claude, a log of every change, and entries the owner edits or deletes in Food like their own (the in-app list with Undo went on 29 Dec 2026). See [architecture.md section 5](architecture.md#5-claude-integration-phase-1) and [LLD.md section 9b.7](LLD.md#9b3-write-tools-security-model-undo).

## 5. Data

One local SQLite database (`health`), encrypted with SQLCipher. Main groups:

| Group | Tables | Written by |
|---|---|---|
| Synced data | `health_samples`, `metric_catalog`, `sync_state`, `sync_runs` | Sync (source `garmin`), Garmin export import (`garmin_export`); older rows from freddy (`freddy`) |
| Logs written by the owner | `food_entries`, `drink_entries`, `manual_measurements`, `day_notes`, `goals`, `shopping_trips` | UI (Today, Food, Meal prep, Activities and weight, How I feel) and the health connector |
| Claude | `ai_disclosures`, `consents`, `agent_actions`; `chat_conversations` and `chat_messages` hold the Coach chat's history from before 2.0 | The health connector |
| Settings | `app_settings` (non-secret) | UI |
| Read models | Views `daily_metric_values`, `daily_nutrition`, `daily_alcohol` | Derived |

Full columns and constraints: [LLD.md section 4](LLD.md#4-schema).

## 6. Security and privacy

| Asset | Protection |
|---|---|
| Database at rest | SQLCipher. Random 32-byte passphrase per install, kept by the SQLite plugin in Keystore-backed storage |
| Garmin personal API key, the sync session | Keystore via secure storage. Never in SQLite, so never in a backup. Memory only in the browser build. The Garmin access token lives in memory only |
| Data in transit | HTTPS only (Garmin's endpoints are fixed `https://` URLs; a sync server address typed without a scheme gets `https://`) |
| Cloud sync (phase 2) | Rows sealed on the device (AES-256-GCM, key derived from the account's secret, which the server never has); per-device bearer tokens stored as hashes; the web copy sealed with a non-extractable browser key |
| Backups | Kept in the owner's Even account only (29 Dec 2026). AES-256-GCM with a key derived (PBKDF2-SHA256, 600k iterations) from a secret only the account's devices hold, made from the account data key; older backups keep the password they were made with. The header is authenticated, so any edit makes the file unreadable |
| OS backups | Android auto-backup, adb backup and device-to-device transfer disabled |
| Logs and errors | Network errors never include the URL, key or token. Scripts print counts and field names, not health values |
| Data sent to Claude | Explicit consent per data class (summaries, detailed records, notes) with a policy version; tools without consent are not run; every result sent logged in `ai_disclosures` |
| Changes made by Claude | Through the app's own functions; validated; approved by the owner in Claude; logged in `agent_actions`; what it logs is edited or deleted in Food (the list with Undo went on 29 Dec 2026). Adding is allowed with the connector on; changing or deleting an entry needs its own permission (Settings > Connections). Injected instructions (in photos or notes) can at most ask for a change the owner sees |
| Who owns the data | One identity: on a connected device the sync account is the user, its backups name it and only restore on a device of the same account (or one never connected). A phone that never connects can bind its data to a Google account (its stable id, no token stored); another account cannot restore into it. Not a lock: SQLCipher protects the data either way |

Threats not covered in phase 1: a rooted or unlocked phone in an attacker's hands while the app is open, and a weak account password chosen by the owner, which now also guards the backups (minimum length 8 is enforced).

## 7. Deployment

| Target | How | Status |
|---|---|---|
| Android (S23) | `npm run android:sync` (build, `cap sync`, hardening script), then `gradlew assembleDebug` or the VS Code tasks; or `npm run docker:apk` (pinned toolchain, also in CI). `npm run test:device` checks the installed build | Passes on a Galaxy S23-shaped Android 16 emulator (27 Oct 2026); not yet on the phone |
| CI | `.github/workflows/release.yml` (push to `master`) and `secrets.yml` (every PR and push: licence, private files, commit emails, gitleaks). PR test CI (`ci.yml`) and the release emulator job removed to save Actions minutes | Added 27 Oct 2026, cut 30 Oct 2026; leak check 9 Nov 2026 |
| Release | `.github/workflows/release.yml` on a push to `master` (merging `develop`): signed release APK in Docker, checked (`scripts/release-check.mjs`), then tag `v<version>` and a GitHub release with the APK. Release key outside the repo, in GitHub secrets for CI (dev-setup.md section 6) | Added 27 Oct 2026 |
| Source | Public on GitHub under the AGPL-3.0-or-later; no secret, key or health data in any commit (dev-setup.md 6b) | Public, Nov 2026 |
| Web app and sync server | Vercel Hobby (the function in Paris, next to Neon, inside the EU): the web build (`npm run build:web`) as static files and the sync API as one function (`api/index.ts`; `vercel.json` rewrites `/v1/*`, `/health`, `/mcp`, `/oauth/*` to it). Neon free Postgres; `npm run vercel-build` migrates it. Locally the same in Docker (`db`, `sync`, `web`) or `npm run dev:web` | Deployed with 0.4 (Oct 2026) |
| Browser | `npm run dev`, UI only, no database | Development aid |
| PC scripts | `scripts/garmin-sync.ts` (`npm run sync:garmin`: real Garmin Personal API -> SQLite file), `scripts/garmin-probe.ts` (which endpoints the key can read, field names only), `scripts/garmin-import.ts` (Garmin account export -> encrypted backup to restore on the phone) | In use |

Native projects are generated and git-ignored; the repo holds only the web code, the Capacitor config and the patch scripts.

## 8. Quality attributes

| Attribute | How it is met |
|---|---|
| Offline first | Everything except sync and the health connector works without network |
| Data durability | Idempotent upserts; one transaction per migration, per sync batch and per restore; encrypted backups |
| Testability | Core depends on interfaces; 410 Node tests, including a fake of the Android plugin's statement splitting and transactions |
| Replaceable source | `Source` interface (`fetchSince(cursor)`); the freddy source was swapped for the Garmin Personal API on 26 Oct 2026 without changes to sync, storage or screens |
| Phase 2 readiness | UUIDv7 keys, `updated_at` / `deleted_at` / `origin_device_id` on user tables, append-only samples |
| Performance | Personal scale. Indexed by (metric, local_day). Restore inserts in multi-row batches to limit bridge calls |

## 9. Phase 2 (built for 0.4)

A Hono + Postgres server keeps each account's rows sealed on the device and synced by last write wins on `updated_at`; the phone and the web app push an outbox and pull by sequence number. Accounts come from invites (email and a recovery passphrase), more devices join by pairing, friends see daily summaries per shared kind, and admins manage invites, accounts and quotas, also through Claude with the admin MCP server. None of this changed the phone schema rules. Decisions: [architecture.md section 6](architecture.md#6-phase-2-server-sync-web); people and flows: [users.md](users.md). Still open: Google sign-in on the web, a QR scanner for pairing, the Claude key behind a server proxy.
