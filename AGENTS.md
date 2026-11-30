# Working on Cued

Read [CONTEXT.md](CONTEXT.md) (domain terms), [docs/plan.md](docs/plan.md) (scope), and [docs/adr/](docs/adr/) (decisions) first.

## UI copy

- Write UI text like a DAW (Logic Pro, Ableton): labels, values, and commands only.
- Don't explain behaviour or give usage hints anywhere in the UI, tooltips included.
- Tooltips name the control and its shortcut ("Cycle (C)"), or show a value ("Volume 80%").
- Sheets have a title and fields; add a message only to confirm something destructive.
- Empty states: a title, at most one short line, and the action as a button.
- Write domain nouns in Title Case, as CONTEXT.md names them (Song, Section, Click Track).
- Add every UI string in both `src/i18n/en.ts` and `fr.ts`.

## Code

- Keep `src/domain` pure and tested; every edit is an Action through the reducer.
- Use one shared way to do a thing (`commands.ts`, `menus.ts`); don't copy code.
- Prefer battle-tested libraries over your own code; ask the user before adding a library or porting code.
- Run `npm run typecheck` and `npm test` before every commit.
- Run `npx fallow audit --base origin/main` and `npx fallow --health-baseline .fallow-health-baseline.json` before a PR; both must exit 0.
- Don't add to `.fallow-health-baseline.json`; re-save it (`npx fallow health --save-baseline .fallow-health-baseline.json --baseline-mode identity`) only to shrink it.
- Don't split a deep module just to satisfy fallow; say so in the PR.
- Use `fallow-ignore` only for false positives, with a reason after `--`.

## Git

- Work on a feature branch; never commit to `main`.
- Never push without the user's go-ahead for that push.
- Never merge a PR; the user merges.
- Never add `Co-Authored-By` or any other attribution to commits or PRs.
