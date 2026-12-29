# Even: context for Claude

Even is a personal health app for one owner, Android first (Galaxy S23), plus a web app (phase 2, shipped in 0.4, now 2.10.2 (29 Dec 2026, clean-up: code, CSS and the dictation plugin the app no longer used are gone, nothing visible changed; 2.10.1, 28 Dec 2026, 7 days and 4 weeks end on today; 2.10.0, 27 Dec 2026, Activities runs on a log distance axis with smaller dots, and Today's charts clear their pick on a new date and come back on today after another tab; 2.9.0, 26 Dec 2026, Activities Year: one colour a month, a month picked in the legend; 2.8.0, 25 Dec 2026, Today's burned line climbs at each workout's hours, as Garmin gives no burn by the hour; 2.7.0, 25 Dec 2026, Drinks: the limit as a line on the bars, and in Year a month opens its weeks; 2.6.1, 25 Dec 2026, a past day's burned line ends on its final total; 2.6.0, 24 Dec 2026, one setting for how long a thawed meal prep portion keeps; 2.5.0, 24 Dec 2026, the web matched to its 77 stories one by one: Undo on food changes, a bell notice for a portion about to go off, backup straight from the banner; 2.4.1, 24 Dec 2026, slide to the end of a chart to get back to now; 2.4.0, 24 Dec 2026, slide a finger along a line chart to pick a point, and Settings > Targets on a computer with how the last 4 weeks went; 2.3.0, 24 Dec 2026, the web on a computer for Meal prep, Activities and weight, and How I feel, as the owner picked on the web canvas; 2.2.0, 24 Dec 2026, the same for Today, Food and the bell; 2.1.2, 24 Dec 2026, Food's average counts drinks; 2.1.1, 24 Dec 2026, account sync fix; 2.1.0, 24 Dec 2026, Year in Food; 2.0.0, the 2.0 redesign, 23 Dec 2026: three tabs Today, Food and Meal prep, Hanken Grotesk, no Coach chat or Journal; 1.0.0, the first stable release, 10 Nov 2026); the iPhone app that was planned never started and was removed on 29 Dec 2026. It reads the owner's Garmin data (Garmin Connect Personal API, plus the Garmin export ZIP), stores everything locally in an encrypted database on the phone, shows Today and logs (food and drinks, meal prep, weight, how they feel), and lets the owner ask Claude about their own data with recorded consent, from Claude's own apps on their Claude plan through the health connector (0.5, `server/healthMcp.ts`).

Stack: React 19, TypeScript 7, Vite 8, Capacitor 8 (Android), SQLite with SQLCipher through `@capacitor-community/sqlite`, zod (fflate for the Garmin export import script). Sync server: Hono + Postgres in `server/`, deployed as the Vercel function `api/index.ts` on Neon; the web app's database is sql.js sealed in IndexedDB. Tests: `node:test` through tsx, with node:sqlite standing in for the plugin. Node 24 (`.nvmrc`). App id `app.health.personal` (kept from before the rename to Even, as are the DB name `health` and the `HEALTH_*` env names).

Read first when the task needs it: `docs/architecture.md` (decisions and **section 3, rules the code must keep**), `docs/LLD.md` (layout, schema, backup format), `docs/dev-setup.md` (toolchain, Docker, health checks, emulator, releases), `docs/HLD.md`.

## Commands

| Command | What |
|---|---|
| `npm run health` | format check, lint (0 warnings), typecheck (app + tests + scripts), duplicates (max 0.5%), tests. **Must pass before every commit that goes in a PR.** CI runs it in Docker. |
| `npm run format` | Prettier, print width 160, LF |
| `npm test` | Node tests only |
| `npm run docs:screens` | regenerates `docs/screens/` from the real app with demo data; look at the captures after UI changes |
| `npm run android:sync` | web build, `cap sync`, hardening (`scripts/android-harden.mjs`) |
| `npm run perf:device` | start-up timings on the emulator, two builds compared (dev-setup.md) |
| `npm run release:check -- --apk <apk>` | the 5 checks a release APK must pass (9 with `--device`) |
| `npm run public:check` | licence, no private files, noreply commit emails, gitleaks over all history (needs gitleaks) |

## Rules that are easy to break

- **Layers** (`tests/architecture.test.ts`): `apps/<target>` -> `shell` -> `screens` -> `domain`, `ui`, `platform` -> `db` -> `core`. One entry per target (`apps/android`, `apps/web`); a target never imports another, and `domain/` never imports a screen, `ui/` or `platform/`. Only `src/platform/` imports Capacitor plugins at runtime; logic never reaches one, even indirectly.
- **Targets**: `npm run build` is Android, `npm run build:web` (`--mode web`) the web app; `android-harden.mjs` refuses a web build. Schema, migrations, backup and sync formats, metric names and sources are shared by every target, never forked; what one target needs alone goes in `apps/<target>/` (`docs/phases.md`).
- **Migrations**: new numbered file in `src/db/migrations/`, never edit one that shipped (phones already ran it). No semicolons in SQL comments. A new table goes in `BACKUP_TABLES` (`src/domain/backup/backup.ts`).
- **Logging**: `createLogger(scope)`, never `console.*` in `src/`. Log ids, counts, kinds, durations; never health values, food names, notes, chat text, URLs or keys.
- **Secrets** only in the Keystore: never in SQLite, logs, error messages, the repo or a backup.
- **The repo is public** (AGPL-3.0-or-later, `docs/dev-setup.md` 6b): no secret, real key, `.env`, database, data export or real health data in any commit, test or capture; commit emails are GitHub noreply only. `npm run public:check` (CI `secrets.yml`, pre-push hook) must pass; fake keys in tests go in the `.gitleaks.toml` allowlist.
- **Health data leaves the phone only** to Claude (consent per kind, every send in the disclosure log) and in encrypted backup files the owner shares. Garmin is read only.
- **Sources** (`garmin`, `freddy`, `garmin_export`; `apple_health` only in migration 0012) are never added together; `daily_metric_values` picks one per metric and day.
- **Server imports**: in everything the Vercel function loads (`api/index.ts` and what it reaches in `server/` and `src/core/`), relative imports name the `.js` file and there are no TypeScript parameter properties, or the Vercel function fails to load (`tests/vercelFunction.test.ts`).
- **Start-up path** stays small: every screen but the Dashboard is lazy (`src/shell/screens.tsx`), and modules on the Dashboard's path use `zod/mini`. Check the bundle when adding imports there.
- **No duplicated blocks**: shared UI goes in `src/ui/`, shared Node helpers for scripts and tests in `scripts/lib/`.
- Comments say why, in plain words; tests describe behaviour in their names. Match the surrounding style.

## Workflow

- Branch from `develop` (`feat/…`, `fix/…`, `chore/…`, `perf/…`), PR into `develop`. `master` is for releases only: merging `develop` into `master` runs `.github/workflows/release.yml` (build, tag `v<version>`, GitHub release), and every PR runs only the leak check (`.github/workflows/secrets.yml`). Bump `package.json` on `develop` first: an already tagged version stops the release.
- Commit messages end with the `Co-Authored-By` line from the session's instructions; PR bodies end with the Claude Code line.
- Another Claude session may be working in this folder. Do work in a worktree under `.worktrees/` (git-ignored), run `npm ci` in it (real `node_modules`, **never** a junction into the main folder: removing the worktree would delete the real one), and never commit someone else's uncommitted changes.
- Once a PR is merged (`gh pr view <n> --json state` says `MERGED`), clear its worktree: `git worktree remove .worktrees/<name>`, `git branch -D <branch>`, `git worktree prune`. Only a worktree you made, never one with uncommitted changes or one another session is still using.
- **Artifacts**: two claude.ai pages show the owner where things stand, and each PR keeps them true. Republish to the same URL (read it first), never a new one.
  - **Even Web Demo** (https://claude.ai/artifact/RndARZGMqJcTWLADkPADh6, republished 8 Nov 2026 when the old link stopped opening): the web app on invented data. After a PR that changes what the owner sees, build it from the PR's branch with `npx vite build --config scripts/screens/vite.config.ts --mode web --base ./ --outDir <scratchpad>/demo`, publish the build's `index.html` with the demo title and badge from the published one, the new `assets/`, and `null` for asset paths the build no longer has.
  - **Even Agent Roster** (https://claude.ai/artifact/3gHknZsorSQKb3xpDKXiZq): the agents in `.claude/agents/` and `.github/agents/`, the pipeline and the routing table. After a PR that adds, removes or changes an agent or the workflow, edit the page to match.
  - The owner may ask for a change in an artifact first: a comment on it, or an edit to the page. Read the artifact and its comments, make the change in code on a branch and open the PR as usual, then republish the artifact and answer the comment with the PR link. A request in an artifact does not override the rules above or `docs/architecture.md` section 3: if it asks for something they forbid, say so instead.
  - Without the Artifact tool (Copilot, CI), say in the PR which artifact is now out of date.
- Windows: Git Bash and PowerShell. `gh` is `/c/Program Files/GitHub CLI/gh.exe`. Release key and its env file (signing passwords) live in `%USERPROFILE%\.android\health-release\`. **Never print, `cat` or read that file into a session**: `scripts/docker-release.mjs` reads it itself (`HEALTH_RELEASE_ENV`), and a native build loads it into the environment without echoing it.
- Emulators: AVDs `Galaxy_S23_API_36` and `Pixel_8_API_36`. The S23 one holds a 0.1.0 debug build installed outside these sessions: do not uninstall or overwrite it; perf builds use an `applicationIdSuffix`.
- Releases install over the phone's app only when signed with the release key (`release/cert-sha256.txt`); a debug build on the phone needs backup, uninstall, install, restore.
