# Even documentation

Even is a personal health app for Android, with a web app: Garmin data straight from the Garmin Connect Personal API, kept in an encrypted local database, with daily screens, manual logs and Claude on top. Phase 1 runs entirely on the phone; phase 2 (0.4) adds a sync server, accounts and the web app, with rows sealed on the device; 0.5 adds the health connector for Claude's own apps; 2.0 (23 Dec 2026) is the redesign around Today, Food and Meal prep. The code is public under the AGPL-3.0-or-later ([LICENSE](../LICENSE)).

## Which document to read

| Document | Read it when you want to know | Contents |
|---|---|---|
| [architecture.md](architecture.md) | **Why** it is built this way | Decisions in force, rules the code must keep, open risks, rejected options, the open question for the owner, next steps |
| [users.md](users.md) | **Who** uses Even in phase 2 | Accounts, devices, friends, the operator; each case step by step (first phone, adding the web, recovery, friends and shares); server tables; order of work for 0.4 |
| [HLD.md](HLD.md) | **What** the system is and how data moves | Context, components, main flows (start, sync, backup, Claude), data groups, security, deployment, quality attributes |
| [LLD.md](LLD.md) | **How** a part works in the code | Repo layout, interfaces, database driver and its quirks, the full schema, the Garmin Personal API client and mapping, sync algorithm, backup file format and merge rules, tests, how to extend |
| [phases.md](phases.md) | **What comes next**, per target | How the code splits per target; Android, the web app; what each needs before it is deployed |
| [dev-setup.md](dev-setup.md) | **How to build and run** on this PC | JDK 21 and Android SDK install, environment variables, emulator acceleration, VS Code extensions and tasks, debugging the WebView, Docker, releases, the public repo's licence and leak check (6b) |

New to the repo: read this page, then the HLD, then the parts of the LLD you need. Before changing a decision, read architecture.md.

## Status (29 Dec 2026, version 2.11.0)

| Area | State |
|---|---|
| Encrypted local database (SQLCipher), migrations at startup (0001 to 0020) | Built, tested in Node |
| Garmin Personal API sync in the app (personal API key in the Keystore, sync on launch, on resume and on demand, native HTTP) | Built, tested; real sync verified from a PC |
| Garmin history import (export ZIP, on the phone in Settings > Connections or on a PC as an encrypted backup) | Built and tested (`domain/import`, `npm run import:garmin`) |
| Encrypted backups in the Even account, sealed with the account's key (no password, no file, since 2.11.0); Android auto-backup off | Built, tested |
| App 2.0: Today, Food and Meal prep as the phone's tabs; Activities, weight and How I feel (one page, from the photo) and Settings opened from Today; the web app's side menu and its computer layouts (2.2 to 2.5) | Built and tested; screens in `docs/screens/` |
| Today (day, 7 days, 4 weeks, year: balance ring, macros, drinks, tonight's portion, meals, how you feel, shopping, the watch's lines with a finger to pick a point) | Built and tested |
| Food (Eat again with starred meals, drinks with the weekly limit, year view) and Meal prep (plan, stock and thaw times, recipes, shopping lists, spending) | Built and tested |
| Claude through the health connector (questions, logging food, drinks, meal prep, shopping, measurements, notes and goals; consent per kind, disclosure log, every change logged and editable in Food) | Built and tested (`src/domain/claude/`, `server/healthMcp.ts`, users.md section 10). The in-app chat, its engine and the API key flow were removed in 2.0 and 2.10.3; Settings > Connections offers to remove a key an older version saved |
| Google sign-in (optional; one owner per install) | Built and tested (`domain/account`); needs the Google Cloud setup (architecture.md 5b) |
| Sync server, accounts, devices, pairing (code or QR), friends, admins and the admin MCP server | Built, tested and deployed on Vercel (Paris) + Neon (`server/`, `domain/cloudsync/`, users.md); locally in Docker or `npm run dev:web` |
| Web app (connect gate, side menu, database sealed in the browser, gone after 30 days without use) | Built and deployed (`apps/web/`, phases.md) |
| Quality gates | `npm run health`: format, lint, types, duplicates (0.5% at most), 444 tests with at least 80% coverage overall and of each PR's changed lines (94% of lines on 29 Dec 2026), architecture rules, start-up budget. Required on every PR in CI (`checks.yml`), with the leak check (`secrets.yml`) |
| Public repo | AGPL-3.0-or-later (`LICENSE`). `npm run public:check`: licence, no private files tracked, GitHub noreply commit emails, gitleaks over the history; in CI and the pre-push hook (dev-setup.md 6b) |
| Releases | Merge `develop` into `master`: signed APK built and checked in Docker, tagged `v<version>` and published as a GitHub release (`release.yml`, dev-setup.md section 6) |
| iPhone app and Apple Health | Planned, never started; removed 29 Dec 2026 (dev-setup.md section 7) |

## Quick start

```bash
npm install
npm test                    # 444 tests, no device needed
npm run coverage -- --report  # the same with coverage, and the least covered files
npm run health              # format, lint, types, duplicates, tests with 80% coverage, budget: before every PR (CI requires it)
npm run docker:test         # the same in the pinned Docker toolchain (standard before a PR)
npm run public:check        # licence, private files, commit emails, gitleaks (needs gitleaks, dev-setup.md 6b)
npm run build               # typecheck + Vite build
npm run dev                 # browser: UI only, no local database
npm run dev:web             # the web app on :5173 with the sync server on :8787 (PGlite, no Docker)
```

Android build, emulator and VS Code tasks: [dev-setup.md](dev-setup.md).

Real Garmin data on your PC (needs `.env` with `GARMIN_API_KEY`, see `.env.example`):

```bash
npm run sync:garmin                                         # in memory
npm run sync:garmin -- --db health.sqlite                   # keep a file
node --env-file=.env --import tsx scripts/garmin-probe.ts   # which endpoints work for the key (field names only)
npm run import:garmin                                       # Garmin export ZIP in imports/garmin/ -> encrypted backup (git-ignored)
```

On the phone (needs Android Studio and the Android SDK):

```bash
npx cap add android         # once; android/ is generated and git-ignored
npm run android:sync        # build + cap sync + disable Android backups; run after every change
npx cap open android        # build and run on the device from Android Studio
```

## Glossary

| Term | Meaning |
|---|---|
| Garmin Personal API | Garmin's read-only API for your own data. A personal API key (made in Garmin Connect, shown once, expires on a date you pick) is traded for a short-lived access token |
| freddy | Third-party hub the app synced through until 26 Oct 2026. Its code is gone; rows it stored (source `freddy`) stay and are shown where the Personal API has nothing for that day |
| Sample | One reading stored in `health_samples` (one metric, one local day, one device) |
| Local day | Calendar day (`YYYY-MM-DD`) in the time zone in force for that reading |
| Cursor | Where the last sync of a source ended (for Garmin: a local day; the next sync reads again from there). Stored in `sync_state` |
| Source priority | The same reading can be stored by the Personal API (`garmin`), freddy and the export (`garmin_export`). `daily_metric_values` shows one of them per metric and day, in that order (migration 0009) |
| SqlDriver | The 3-method database interface the core code uses, so it runs on the phone and in Node |
| Live row | A row whose `deleted_at` is NULL (soft delete) |

## Keeping these docs current

- A decision changes: edit [architecture.md](architecture.md) and date it.
- A new migration: update [LLD.md section 4](LLD.md#4-schema) and the data table in [HLD.md section 5](HLD.md#5-data).
- A new component or flow: update the HLD diagrams.
- A release: the status table above, and the version in the README and phases.md.
- A new workflow, secret or dependency: dev-setup.md (section 6 or 6b; a new dependency's licence must be AGPL-compatible).
