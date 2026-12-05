# 07 · Implementation plan

The brief proposes phases 0–9. This plan keeps the intent but **reorders for risk**:
1. Prove the infrastructure, auth and sync spine with one real journey first.
2. Then make the client's daily loop complete, because that is what replaces Kahunas.
3. Leave the delight features until clients can live in the app.

Each phase ends with:
- Playwright journeys and unit tests green
- screenshots reviewed
- a preview deploy with **synthetic data**
- a demo to Rhys

Nothing goes to production without review.

| Phase | Outcome | Contents | Exit check |
|---|---|---|---|
| **0 · Discovery (this delivery)** | Decisions and prototype | Docs, draft schema with tested RLS, motion/feedback/offline foundations, 4-screen prototype, test harness | Rhys approves architecture, budget and direction |
| **1 · Spine** | A signed-in client logs a real workout that syncs | Provision DB/auth/R2/email (after approval). Drizzle migrations from `db/schema.sql`. Better Auth with coach MFA. `authz` layer. `/api/sync` with `processed_op`. CSP. CI (typecheck, unit, e2e on preview). Seed synthetic coach + 12 clients. | Two-tenant isolation tests pass via API and SQL. Offline log → reconnect → server has exactly one copy. |
| **2 · Training loop** | Programmes replace spreadsheets | Exercise library (own + free-exercise-db import with licence fields). **Programme builder with versioning and scheduled publish.** Client Train tab and session history. Exercise history and PR feed. | Rhys builds a 4-week block in < 20 min. Edits create v+1 without altering logged history. |
| **3 · Nutrition + habits** | Client daily home complete | Macro targets per day type (versioned), daily logging, weekly average, habits, client home wired to real data | Same numbers as `src/domain/nutrition` tests. No invented food values. |
| **4 · Check-ins + progress** | Weekly review moves off Kahunas | Check-in form builder (versioned), photo upload (EXIF strip, signed URLs), weight trend, coach review queue + reply | Photo never reachable without auth (tested). Review in < 2 min per client. |
| **5 · Coach workspace** | Rhys runs the business from here | Triage table on real data, client panel, keyboard flow, bulk actions, scheduled changes, data export, audit views | 50-client triage in one screen. Export round-trips. |
| **6 · Messaging + notifications** | Contact without WhatsApp | Threads per client, attachments, Web Push (installed PWAs), email fallbacks, quiet hours | No health data in notification text (tested). |
| **7 · Migration (pilot)** | 3 real clients live | Run [09-kahunas-migration.md](09-kahunas-migration.md) for 3 volunteers, then parallel-run with Kahunas for 2 weeks | Requires **separate approval**. Security checklist signed off. |
| **8 · Engagement + polish** | It feels premium | Achievements, milestones, RDH Replay (monthly/annual recap), share receipts, roadmap view, motion pass on real devices, accessibility audit | iPhone + Android device test of haptics and motion. WCAG 2.2 AA checks. |
| **9 · Automation + optional AI** | Less admin | Rules (missed check-in nudges, phase-end prompts), weekly summary email, AI drafts behind coach approval | Every AI output requires approval. Cost cap enforced. |

Then: full migration of the remaining clients, and cancel Kahunas after one clean billing cycle.

## Why this order differs from the brief
- **Auth, RLS and sync come before any more UI.** They are the expensive mistakes. The UI patterns are already de-risked by the prototype.
- **The programme builder moves ahead of nutrition.** Training logging is the daily-use feature and needs real programmes to be useful.
- **Engagement features (replay, achievements) move after migration.** They delight people already living in the app. They don't help get them there.
- **Migration is a pilot, not a big bang.** Kahunas has no bulk export, so each client is a manual step anyway. Do three, learn, then batch.

## Working agreements
- Synthetic data only until phase 7 approval.
- Every PR runs typecheck, unit tests, Playwright (mobile + desktop) and the screenshot review.
- Docs are updated alongside the code: decisions go in `01-architecture.md`, open questions in `08-open-decisions.md`.
