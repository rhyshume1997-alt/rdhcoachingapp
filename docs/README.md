# RDH Coaching platform · Phase 0 discovery

Prepared 5 Dec 2026. **Status: Phase 1 live mode built** (D-38, D-39). The live app (`RDH_MODE=live`) runs on Rhys's homelab with real accounts and Postgres; the rest stays a demo with synthetic data. No paid infrastructure.

| # | Document | Brief deliverable |
|---|---|---|
| 01 | [Architecture and decisions](01-architecture.md) | 1. Recommended product architecture |
| 02 | [Infrastructure costs](02-infrastructure-costs.md) | 2. Verified cost comparison |
| 03 | [Design system](03-design-system.md) | 3. Visual direction grounded in RDH branding |
| 04 | [Database design](04-database.md) + [`db/schema.sql`](../db/schema.sql) | 4. Detailed database design |
| 07 | [Implementation plan](07-implementation-plan.md) | 5. Prioritised implementation plan |
| 05 | [Security and privacy](05-security-privacy.md) | 6. Security and privacy assessment |
| 08 | [Open decisions](08-open-decisions.md) | 7. Unresolved technical decisions |
| — | Prototype: `npm run dev`, then `/` | 8. Visual prototype (client home, active workout, completion, check-in, coach workspace), light and dark |
| 06 | [Haptics and platform feedback](06-platform-feedback.md) | Feedback abstraction, honest iOS limits |
| 09 | [Kahunas migration](09-kahunas-migration.md) | Migration strategy |
| 10 | [Datasets and platform facts](10-datasets-and-platform-facts.md) | Licences, food data rules |
| 11 | [Testing](11-testing.md) | QA strategy |
| 13 | [Other coaching apps](13-other-apps.md) | What was taken from Everfit, HubFit, Trainerize, TrueCoach and 1Fit, and what was left out |
| 14 | [Who did what](14-who-did-what.md) | Named alerts, automatic messages, published focus and recording: what goes out, the review, and how to go live or roll back |
| 12 | [Short-on-time sessions, demos, calculator, notes, check-ins, roadmaps, meal plans](12-training-and-check-ins.md) | Features added after the Phase 0 review |
| — | [Homelab runbook](../deploy/homelab/README.md) | Running the live app at home: Docker, tunnel, backups, restore, updates |
| — | [Research sources](appendix-research-sources.md) | Prices, licences and facts, with URLs and verification level |

## Product requirements (summary)

**Goal:** replace Kahunas (£36/month) with an RDH-branded platform that clients enjoy opening daily and that saves Rhys review time. Infrastructure should cost under £10/month at 25–50 clients.

### Client (installed PWA, phone first)

The **Today** tab shows:
- the phase
- today's session with a start button, above the fold
- the week strip
- macro targets
- habits
- Rhys's note
- the check-in due date (opens the weekly check-in: questions, progress photos and other images, saved as a draft on the phone)
- recent wins
- the newest unread announcement from Rhys, pinned ones first, until it's read

The **Train** tab:
- Log offline-safe workouts:
  - one tap completes a set at the suggested load
  - a custom keypad for changes
  - rest timer
  - supersets
  - swaps when the kit's taken: Rhys's picks first, then other exercises for the same muscles, each with its own numbers
  - undo
  - "How long have you got?": fit the session to 25–45 minutes with supersets, shorter rest, rest-pause, clusters or fewer sets, each change listed
  - how-to cues under every exercise, a demo or guide link, and a load calculator with an "aim for" line
  - the client's own notes per exercise and per workout
- PRs are detected deterministically.
- The completion screen shows volume, a weight comparison, PRs and the week's progress. It has a private-by-default share receipt.

The other tabs:
- **Food:** day-type macro targets, daily totals, weekly average. Meal plans if prescribed.
- **Progress:** since you started (lifts then and now, Rhys's targets, the next milestone, a timeline). Weight trend and photos stay private and off this page.
- **Coach:** announcements, PDFs and wins from Rhys. A messages thread comes later.

### Coach (desktop)
- A triage table that answers "who needs me today and why". It shows adherence, weight trend and the check-in queue.
- A client panel with a weight chart and nutrition edits. Edits show a live diff and are scheduled, never applied silently.
- A programme builder with versions and scheduled publish.
- A review queue, messaging, data export and an audit trail.
- Keyboard first: J/K, [ ], M, ⌘K.

### Non-negotiables
- Synthetic data until migration is approved.
- Server-side authorisation plus RLS. No admin keys in the browser.
- No invented nutrition values, no scraped exercise media, no MyFitnessPal.
- Rest days never break consistency. No rewards for overtraining. No gambling mechanics.
- Bodyweight and photos are never in shared content.
- Calm motion: nothing moves on its own. Reduced motion is respected.
- Light and dark themes (System by default), warm neutrals with a soft blue accent.

## Information architecture

```
Client PWA (/client)                     Coach workspace (/coach)
├─ Today (home)                          ├─ Today (triage table + queues)       ← prototype
│   ├─ states: training / done /         ├─ Clients
│   │  rest / behind          ← prototype│   └─ Client: overview · training · nutrition ·
│   └─ Weekly check-in        ← prototype│
├─ Train                                 │      check-ins · progress · messages · settings
│   ├─ Time fit → active workout ← proto ├─ Programmes (builder, templates, versions)
│   ├─ Completion             ← prototype├─ Check-ins (review queue)
│   └─ History · exercise detail         ├─ Messages
├─ Food (targets · log · plan)           ├─ Library (exercises, foods, forms)
├─ Progress (weight · lifts · photos ·   ├─ Automations
│   roadmap · replay)                    └─ Settings (account, MFA, export, billing)
└─ Messages
Settings (feedback: haptics/sound/motion, notifications, privacy, sign out)
```

## Prototype map

| Route | What to try |
|---|---|
| `/client` (`?state=done`, `rest`, `behind`) | Home in four states. Tick a habit, then undo. |
| `/client/workout` | Pick a time (try 35 min) or Full session. Tap **Log set** repeatedly. Tap a value for the keypad. Hit the top set for a PR. Open **Calculator**, **Guide** and **Add note** under an exercise. Reload mid-workout. Toggle offline. |
| `/client/check-in` | Answer, press send with gaps, attach photos, reload (the draft stays), send |
| `/client/workout/complete` | Completion choreography (tap to skip), share receipt |
| `/coach` (1440px+) | J/K to move, ⌘K to search, carbs ± to see the kcal diff |
| `/client/workout`, kit taken | Tap **Swap** on an exercise. Incline DB Press comes with its own last-time numbers; Machine Row has none, so it asks for a weight. Swap after logging a set and the logged ones stay put |
| `/coach/library` | Rhys's swap picks per exercise (Barbell Back Squat → Hack, Pendulum, Leg Press). Reorder, remove, switch off suggestions, and the client's swap list changes |
| `/coach/updates` | Send an announcement to The Standard (4 clients), pin it, attach a PDF. Upload a PDF (try a non-PDF too). Edit a suggested win and send it. Then open `/client` as Jamie |
| `/client/coach` | Announcements (tap to read, the dot clears), wins from Rhys, files (opens the PDF) |
| `/client/progress` | Then and now for main lifts, Rhys's targets, next milestone, timeline |
| `/client/roadmap` | Tap the phase strip on Today. Jamie is week 6 of 16 of Growth block 2, mostly on track: sessions and steps close, the rest on track |
| `/client/food` | The Food tab. Switch training/rest day. Tap **Swap** on the oats and pick rice: 75g, with what else changes. Reload, then **Back to Rhys's plan** |
| `/coach/plans` | Jamie's roadmap with live status. Untick **Show Jamie the weight trend aim** and check `/client/roadmap`. Make Mini cut 40 weeks to see the overlap warning. Pick Callum (needs a look) or someone with no roadmap |
| `/coach/plans?tab=meals` | Change the oats to 100g, publish v4, then open `/client/food`. Add a label food with kcal 39 instead of 390 to see it refused |
| `/coach/automations` | Reminders to clients and your morning list. Edit the training-day words and watch Jamie's week change; type "82kg" or "streak" and see it refused; switch off "Gone quiet" on **To you** |
| `/client/reminders` | The bell on Today: what's been sent, which ones Jamie gets, quiet hours, and turning on notifications for the phone |
| `/coach/onboarding` | Jamie's invite link, welcome video and note, and how far each client has got. Try a non-https link, then a Loom link. **Steps for everyone**: switch one off, add your own |
| `/join/k7m2q9w4xh3p` | The invite Jamie gets. Accept it, then try the link again (it's used) |
| `/client/start` | Start here, one step at a time: Rhys's video and note, name, install, the tour, a practice set, check-in day. Then Today loses its Start here card |
| `/client?tour=1` | The tour on its own |
| `/login` | Sign in with Face ID or fingerprint, or an email link (demo) |
| `/client/workout/complete` | Scroll to **What today showed**: beat last time, on course for Rhys's target, up since you started |
| `/coach/setup` | Pick a tier, edit a question or habit, publish. Then open `/client/check-in` and `/client`: Jamie is on The Standard. Move Jamie to another tier and the habits change. **Reset demo** puts it back |
| `/client/more` | Tap Jamie's initials on Today. Everything else lives here |
| `/client/book` | Pick PT session, then Tue 8: taken slots say "Taken", never who. Book 07:00, then cancel it |
| `/client/cardio` | Log a 30-minute walk. The bar stops at 100% however much is logged |
| `/client/goals` | Jamie's goals with the route to each. Propose one; try "Lose 5kg" and see it refused |
| `/client/progress` | "This block so far", the bag-of-cement comparison, % there and the goal chart |
| `/client/exercises`, `/client/library` | Search an exercise and open its demo. The library only shows what's aimed at The Standard |
| `/client/billing` | Plan and payments. **Change card or bank details** (demo), then **End my coaching** and **Keep my coaching** |
| `/client/refer` | Jamie's code and link, and counts only |
| `/client/message` | Message Rhys on WhatsApp (opens wa.me) and what goes where |
| `/coach/bookings` | Grey out a slot or a day, change hours and session types, see the week |
| `/coach/goals` | Agree Sophie's proposed goal, set cardio targets, see who's well over |
| `/coach/content` | Add a library item for one tier; paste a demo link (try http://) |
| `/coach/business` | Takings, fees, notices, prices and Stripe payment links per tier, bring-a-friend settings, WhatsApp |
| `/coach/integrations` | What plugs in, and when |
| any screen | Theme button (sun/moon) cycles System → Light → Dark |

Screenshots of every screen in both themes are in [`docs/screens/`](screens/) (`*-light.png`, `*-dark.png`).
