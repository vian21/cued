# Cued

Rehearsal cue and guide creator for worship leaders. Read these first:

- [CONTEXT.md](CONTEXT.md): glossary (use these terms everywhere)
- [docs/plan.md](docs/plan.md): scope, domain rules, architecture, delivery iterations
- [docs/adr/](docs/adr/): architecture decisions

## Develop

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # domain unit tests (Vitest)
npm run typecheck
npm run samples:import -- "/path/to/Click and Guide Samples"   # refresh public/samples
```

Rules: business logic lives in `src/domain/` (pure TypeScript, no React or browser APIs, fully tested). Everything else is an adapter around it.
