---
applyTo: "**"
---

# Superpowers in this repo

The owner runs Copilot with the Superpowers plugin. Its skills are general; where they and `CLAUDE.md` differ, `CLAUDE.md` and `docs/architecture.md` section 3 win. These are the places they differ.

- **Plans and specs**: `writing-plans` and `brainstorming` save to `docs/superpowers/` and commit there. This repo is public, so keep plans and specs out of commits: write them to `.worktrees/plans/` in the main checkout (git-ignored) or the session's scratch folder, never inside a worktree's own files. A plan never holds health values, keys, tokens or the owner's data.
- **Finishing a branch**: of the options in `finishing-a-development-branch`, use only "push and create a pull request", into `develop`. Never merge locally into `develop` or `master`; `master` takes only release merges.
- **Verification**: in `verification-before-completion`, the command that proves the work is `npm run health` (format, lint, typecheck, duplicates, tests with 80% coverage overall and of the changed lines, start-up budget), which CI requires on every PR. Report its summary; a passing subset is not enough before a PR.
- **Worktrees**: `using-git-worktrees` picks `.worktrees/`, which is right. Run `npm ci` in the new worktree; never link its `node_modules` to the main folder's.
- **Code review**: for `requesting-code-review`, use this repo's reviewers: `security-reviewer` for encryption, secrets, backups, logging, network, the Claude integration and the sync server; `architecture-reviewer` for new modules, imports or dependencies.
- **Test first**: follow `test-driven-development` for bug fixes and for logic in `src/domain/`, `src/db/`, `src/core/` and `server/`: the failing test comes first and stays as the regression test. For layout or spacing changes, check the result in `npm run docs:screens` instead, and keep code already written rather than deleting it.
- **Debugging**: `systematic-debugging` applies as written. Logs never carry health values, food names, notes, chat text, URLs or keys, so never add one to see a value while debugging.
