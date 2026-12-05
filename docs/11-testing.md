# 11 · Testing strategy

| Layer | Tool | What | Status |
|---|---|---|---|
| Domain logic | Vitest | Volume conventions, PRs (no PR without baseline), progression, macros (4/4/9, 5g steps, weekly avg), rest-aware consistency, comparisons | ✅ built |
| Domain: time fit, calculator, demos | Vitest | Fits target with the least change; keeps warm-ups, top set and 2 working sets; only coach-allowed techniques; technique sets never count as records; Epley + RIR, round down, ≤12 reps; only https demo links | ✅ built |
| Offline store + sync | Vitest + fake-indexeddb | Reload survival, account isolation, atomic set+op writes, no duplicate on lost response, parked permanent failures, concurrent resume-or-start, session plan and replan lock, exercise notes, check-in drafts, submit once, media queued | ✅ built (55 unit tests total) |
| Database | PGlite / Neon branch | Schema applies; RLS cross-tenant read/insert/update blocked | ✅ manual check on draft; automated in phase 1 |
| Client journeys | Playwright, Pixel 7 emulation | Hard reload mid-workout keeps sets; rapid taps; undo; custom keypad; PR registers; works offline; reduced motion; start button above the fold; 35-min version adapts and survives reload; disallowed methods flagged; calculator fills and can be overwritten; notes persist; cues and guide; check-in required answers, photos, draft survives reload, send queues media; images re-encoded with no EXIF | ✅ built (17 tests) |
| Coach journeys | Playwright, 1440×900 | Keyboard navigation, ⌘K palette, macro edit with correct kcal diff | ✅ built |
| Visual review | `scripts/review-shots.mjs` | Screenshots of every screen and state in light and dark (`THEME=dark`), console errors fail the run, reviewed by a person each phase | ✅ built |
| Authorisation | Playwright API + SQL | Every endpoint × (own client, other client, no session, wrong role) | Phase 1 |
| Accessibility | axe-core in Playwright + manual VoiceOver/TalkBack | WCAG 2.2 AA; 48px targets; focus order; reduced motion | Phase 8 (basic checks earlier) |
| Real devices | Manual checklist | iPhone (iOS 18, 26), mid-range Android: haptics, install, push, offline in gym | Phase 8, before migration |
| Performance | Lighthouse CI on preview | LCP < 2.0s on 4G mid-range, INP < 100ms on set logging | Phase 1 onwards |

Run locally:
```
npm test                 # unit
npm run e2e              # Playwright (starts next dev); BASE=http://localhost:3100 to reuse a server
node scripts/review-shots.mjs docs/screens               # review screenshots (2x), light
THEME=dark node scripts/review-shots.mjs docs/screens    # and dark
```
