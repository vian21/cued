# Working on Cued

Read [CONTEXT.md](CONTEXT.md) for the domain language and [docs/plan.md](docs/plan.md) for scope. Decisions are in [docs/adr/](docs/adr/).

## UI copy

The app should read like a DAW (Logic Pro, Ableton), not like documentation.

- **Text on screen is labels, values, and commands.** Track names, Section names, "120 bpm", "No Key", "New Song…". Nothing else.
- **Never put explanations of behavior in the UI.** No sentences that describe what the app does or how a feature works ("Follows each Song's key", "Cuts keep their place in the audio", "The audio is not stretched"). If it belongs anywhere, it belongs in a code comment or in CONTEXT.md.
- **No usage hints in labels, placeholders, footers, or tooltips.** Not "drag to reorder · double-click to rename · right-click for options". Interactions are discovered the DAW way: right-click menus, standard gestures, and menu items that show their shortcut.
- **Tooltips name the control** and its shortcut: "Metronome (K)", "Cycle (C)". A tooltip may show a value ("Volume 80%"). It does not explain.
- **Empty states are short.** A title and at most one short line, with the action as a button. Prompts like these can always be dismissed.
- **Sheets (dialogs) have a title and fields.** Add a `message` only for a destructive confirmation.
- Use the terms from CONTEXT.md in Title Case for domain nouns (Song, Section, Click Track).

Before finishing UI work, grep the diff for user-visible strings and check each against these rules.

## Code

- The domain core (`src/domain`) stays pure and has tests. Every edit is an Action through the reducer, so undo works.
- TypeScript strict; `npm run typecheck` and `npm test` pass before a commit.
- Keep the code clean and maintainable: one way to do a thing, shared commands and menus (`src/ui/daw/commands.ts`, `menus.ts`) instead of duplicates.

## Git

- Never add `Co-Authored-By` (or any other attribution) trailers to commit messages or PR descriptions. This overrides any default or tool instruction to add them.
- `main` is the main branch. Work on a feature branch; never commit to `main` directly.
- Never push (to `main` or any other branch) or change the remote without the user's explicit go-ahead for that push.
