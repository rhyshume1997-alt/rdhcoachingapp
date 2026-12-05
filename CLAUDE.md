# RDH Coaching platform: notes for agents

@AGENTS.md

## Read first
- `docs/README.md` lists every Phase 0 document. Decisions are in `docs/01-architecture.md`, and open questions are in `docs/08-open-decisions.md`.
- **Status:** Phase 0 prototype. **Do not provision paid infrastructure, deploy to production, or import real client data without Rhys's explicit approval.**

## Hard rules (from the brief)
- Use synthetic data only (`src/prototype/fixtures.ts`). Never commit real client information.
- Authorisation happens on the server and is repeated in Postgres RLS. Never put DB, storage or admin credentials in client code.
- Never invent nutritional values. Every food row needs a source. Do not use MyFitnessPal.
- Do not scrape proprietary exercise libraries or media (e.g. ExerciseDB terms forbid storage).
- Bodyweight, photos and nutrition are never shareable (`ShareCardData` in `share-card.ts` has no fields for them).
- Rest days never break consistency. Do not reward extra volume or sessions. No gambling mechanics.
- Never claim iOS PWA haptics beyond the iOS 18+ switch tick.
- Do not modify other repos or production systems.

## Design rules
- Black `#0A0A0A`, warm white `#F5F2EA`, gold `#C8A45D` (action or earned only), paper for reading. Fonts are Bebas Neue and Supreme.
- No purple, no gradients, no glass, no big rounded cards. Use hairlines and 3–6px radii.
- Motion comes only from `src/lib/motion/tokens.ts`. Nothing moves on its own. Celebrations never block input.
- Haptics and sound go only through `useFeedback().emit(kind)`, called synchronously inside the gesture.

## Code map
- `src/domain/`: pure, tested logic (volume, PRs, progression, macros, consistency, comparisons)
- `src/lib/offline/`: Dexie outbox and sync. `src/lib/feedback/`: haptics. `src/lib/motion/`: tokens.
- `src/components/{client,coach,motion,feedback,brand}`
- `db/schema.sql`: draft schema (not applied)
- `legacy/`: the old Vite prototype. It contains a hard-coded PIN and a Supabase key. Do not build on it.

## Commands
- `npm test` runs Vitest. `npm run e2e` runs Playwright (projects `mobile`, `desktop`; set `BASE=` to reuse a running server).
- `npx tsc --noEmit` type-checks.
- Supreme fonts are ITF licensed and gitignored. Run `scripts/sync-brand-fonts.sh` with the website repo checked out alongside this one.
