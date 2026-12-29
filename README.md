# <img src="resources/logo.svg" width="36" height="36" alt="" align="top"> Even

Even is a personal health app: wearable data from the Garmin Connect Personal API, local encrypted SQLite, Claude on top. Android first (Samsung S23), with a web app and a sync server since 0.4 and the Claude health connector since 0.5. Documentation: [docs/README.md](docs/README.md) (start there), with the [architecture decisions](docs/architecture.md), the [high-level design](docs/HLD.md) and the [low-level design](docs/LLD.md).

The name is about balance: calories eaten against burned, meal prep in stock against the days ahead, drinks against the weight you would be without them, this month's groceries against the last. The logo, a ring half filled around an equals sign, is [resources/logo.svg](resources/logo.svg), the source of the launcher icon, the favicon and the mark on the About page. The app was called Health until 27 Oct 2026; its Android id (`app.health.personal`) and database name stay as they were, so updates install over the existing app and keep its data, and backups made under the old name still restore.

## Status (2.11.0, 29 Dec 2026)

- **Today, Food and Meal prep**, the phone's three tabs since the 2.0 redesign (23 Dec 2026). **Today**: the balance ring (eaten, burned, what is left), macros, drinks, tonight's meal prep portion, the day's meals, how you feel, the shopping list and the watch's lines (steps, sleep, Body Battery, resting heart rate), for a day, 7 days, 4 weeks or a year. **Food**: the same ranges for what you ate and drank, Eat again with starred meals, drinks with their weekly limit. **Meal prep**: the plan, stock with what is about to go off, recipes, shopping lists and what the supermarket cost.
- **Activities, weight and How I feel** (mood and energy) open from Today's photo, **Settings** from its gear: profile, targets, friends, connections (Garmin and Claude), sync and devices, privacy and data, about. The web app shows them all in a side menu, with layouts of their own on a computer.
- **Garmin**: the Connect Personal API (personal API key in the Keystore, sync on launch, on resume and with the sync button, native HTTP on the phone), and the export ZIP for the history.
- **Claude** reads and logs through the **health connector** in Claude's own apps, on the owner's Claude plan (`server/healthMcp.ts`): consent per kind of data, every send in the disclosure log, every change logged, and what it logs edited or deleted in Food like any entry. There is no chat inside the app since 2.0.
- **Local first**: an encrypted SQLite database on the phone (SQLCipher), encrypted backups kept in the owner's Even account (no password: sealed with the account's key), Android auto-backup off. The **sync server** (Hono + Postgres on Vercel and Neon) keeps each account's rows sealed on the device; accounts from invites with a recovery passphrase, more devices by pairing, friends who see daily summaries, admins. Details: [docs/users.md](docs/users.md).
- **Quality**: `npm run health` (format, lint, types, duplicates, the tests with at least 80% coverage overall and of each PR's changed lines, architecture rules, the start-up budget) is required on every PR in CI. Every screen in light and dark: [docs/screens/index.html](docs/screens/index.html) (`npm run docs:screens`).

**Releases**: merge `develop` into `master` and GitHub builds, checks, tags and publishes the signed APK (docs/dev-setup.md section 6). The iPhone app that was planned never started and was removed on 29 Dec 2026.

## Setup

```bash
npm install
npm test
npm run health            # format, lint, types, duplicates, tests with 80% coverage, budget: before a PR (CI requires it)
npm run format            # Prettier
npm run docker:test       # the same health checks in the pinned Linux toolchain
npm run docker:apk        # debug APK into out/app-debug.apk, no local Android SDK needed
npm run docker:release    # signed, checked release APK into out/app-release.apk (release key outside the repo)
npm run build
npm run dev                         # browser: UI only, no local database (native only)
npm run dev:web                     # the web app with the sync server (PGlite, no Docker); npm run docker:up for the Docker version
npm run import:garmin      # on a PC: Garmin export ZIP -> encrypted backup to restore (the app imports the ZIP itself: Settings > Connections)
npm run sync:garmin        # real Garmin Personal API -> SQLite on this PC (GARMIN_API_KEY in .env); add -- --db file.sqlite to keep it
node --env-file=.env --import tsx scripts/garmin-probe.ts   # which Garmin endpoints work for the key, field names only
```

On the phone (needs Android Studio and the SDK):

```bash
npx cap add android        # once. android/ is git-ignored
npm run android:sync       # build + cap sync + disable Android backups. Run after every change
npx cap open android       # run on the S23 from Android Studio
npm run test:device -- --install android/app/build/outputs/apk/debug/app-debug.apk --fresh   # integration test on the emulator or phone
```

Emulator, VS Code tasks and Docker: [docs/dev-setup.md](docs/dev-setup.md).

## Licence

Copyright (C) 2026 Alfredo Artiles Vallecillo.

Even is free software under the [GNU Affero General Public License v3.0 or later](LICENSE) (SPDX: `AGPL-3.0-or-later`): you may use, study, change and share it, and if you share a changed version, or run one as a network service for others (the sync server, the web app), you must offer its full source under the same licence. It comes with no warranty, and it is not a medical device. Garmin and Claude are trademarks of their owners; this project is not affiliated with them.

Contributing or keeping a fork public: no secrets, no real health data. `npm run public:check` and [docs/dev-setup.md](docs/dev-setup.md) section 6b.

## Next steps

1. Run it on the real S23 (`npm run test:device` with the phone plugged in), then check backup export/share/restore by hand (docs/architecture.md risk 7).
