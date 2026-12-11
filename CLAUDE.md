# RDH Coaching platform: notes for agents

@AGENTS.md

## Read first
- `docs/README.md` lists every Phase 0 document. Decisions are in `docs/01-architecture.md`, and open questions are in `docs/08-open-decisions.md`.
- **Status:** Phase 1 live mode is built and Rhys approved running it with real clients on the homelab (D-38). Everything else is still the Phase 0 demo. **Do not provision paid infrastructure, touch the homelab, or import real client data without Rhys's explicit approval.**

## Hard rules (from the brief)
- Use synthetic data only (`src/prototype/fixtures.ts`). Never commit real client information.
- Authorisation happens on the server and is repeated in Postgres RLS. Never put DB, storage or admin credentials in client code.
- Never invent nutritional values. Every food row needs a source. Do not use MyFitnessPal.
- Do not scrape proprietary exercise libraries or media (e.g. ExerciseDB terms forbid storage).
- Bodyweight, photos and nutrition are never shareable (`ShareCardData` in `share-card.ts` has no fields for them).
- Check-in images are re-encoded on the device (no EXIF/GPS) before they are stored. Never store or upload the original file.
- Time fit never touches warm-ups or the top set, keeps 2+ working sets, and only uses techniques the coach allowed. Technique sets (rest-pause, cluster) never count as records.
- Demo links are https only. YouTube loads via youtube-nocookie and only on tap.
- Rest days never break consistency. Do not reward extra volume or sessions. No gambling mechanics.
- Never claim iOS PWA haptics beyond the iOS 18+ switch tick.
- Do not modify other repos or production systems.
- Swaps: targets and PRs always come from the exercise actually done (`performedExerciseId` on a set), never the original. Same-muscle only. Never log a made-up load.
- From Rhys: audiences are decided on the server and in RLS; clients never see who else got something. Files are PDFs only, checked by magic bytes, ≤20MB, opened from a blob in the phone's viewer. Wins are suggested, never sent automatically, and never for extra volume, extra sessions or bodyweight. Progress quotes real sets.
- Roadmaps: status is worked out from logs over the last two full weeks, never stored. Nothing is judged in a phase's first two weeks, sessions are capped at planned, and losing weight faster than planned is off track, never praised. A hidden weight aim is filtered in RLS, not just on screen.
- Logins: invite-only, one account per client, no client passwords (passkey or one-time email link). Invite tokens are stored only as SHA-256, work once, last ≤7 days. The prototype's sign-in and invite screens must keep saying they're a demo until Phase 1 is real.
- Onboarding: steps and videos are Rhys's (`/coach/onboarding`); don't hard-code onboarding content in client screens. Plain words, one thing per step, everything skippable.
- End-of-session highlights (`engagement/highlights.ts`) only say true things from logged sets. Never volume, extra sessions or bodyweight; projections only toward Rhys's targets, capped at 1% a week, worded "at this rate".
- Reminders: Rhys sets them (`/coach/automations` in the demo, `/rhys/automations` live). At most 2 scheduled a day, never in quiet hours, nothing for paused clients, never on rest days, no streak threats, no health data in the words. Clients can't switch off check-in day. Every send has a dedupe key. The prototype sends nothing and must say so. Live training reminders only go on the client's chosen training days, capped at planned sessions.
- Meal plans: foods come only from `src/data/cofid-foods.json` (made by `scripts/cofid-extract.py`, never hand-edited; loaded into Postgres by the migration `scripts/cofid-sql.mjs` writes) or label foods Rhys enters that pass `labelFoodProblems`. Client swaps stay in the same food group with grams worked out on the main macro.
- Check-in questions and daily habits are Rhys's, set per tier in `/coach/setup`. Clients only ever get the published version for their tier. Don't hard-code questions or habits in client screens.
- Per-client questions (`domain/coaching/client-questions.ts`, `server/live/questions.ts`, `client_checkin_tweak`): on a client's page Rhys can hide, reword (label, help, options, scale words, unit, placeholder; never id or kind) or add questions on top of their tier's check-in or the Q&A. The server merges it into one normal form; nothing on the client's screen says it was changed for them, and they only read their own row. Answers are kept only for questions on their form; a sent check-in keeps the tweak it was asked with (`checkin.tweak`), so Rhys reads old answers against the words actually asked.
- Per-client habits (`domain/coaching/client-habits.ts`, `client_habit_tweak`, `habitsFor()`): the same idea for habits. Rhys hides, changes (label, detail, target, unit; never id, kind or days) or adds habits for one client, within `MAX_HABITS`. Everything that reads a client's habits (Today, ticking, reminders, roadmap steps) goes through `habitsFor()`; ticks stay keyed by habit id.
- Copying (`domain/coaching/copy-plans.ts`): "Copy to other tiers" only writes drafts; Rhys publishes each tier or all at once. When a tier publishes, its clients' hidden or reworded ids that aren't on it any more are dropped (`pruneTierTweaks`); their extras stay. "Apply these changes to other clients" (`applyToClients`) previews first and is all or none.
- Initial Q&A (`/rhys/setup/intake`, `intake_version`, `intake_answer`, `/app/questions`): one per coach, draft then published. A client answers when Rhys asks them, or when the `qa` onboarding step is on and Rhys added them after it was switched on. It saves part-way; Today shows "Answer Rhys's questions" until it's sent. Only Rhys sets `reopened_at` (Ask again) and Rhys never writes answers (trigger). Answers never go in notifications, emails or WhatsApp; Rhys hears "X has answered your questions" (`coach_intake_answered`) and nothing more.
- Bookings: clients only ever get busy ranges for other people's bookings, never names. Booking goes through `book_session()` (grid, hours, greyed-out times, notice, tier, weekly limit); overlaps are refused by Postgres. Greying out never cancels an existing booking.
- Cardio counts toward Rhys's target only up to the target. No praise or bigger bars for extra; well over plan is flagged to Rhys only. No calorie-burn numbers.
- Goals: lift goals are mapped from the client's own sets at 0.25–1% a week. Clients propose, Rhys agrees. No weight or body-fat goals (`goalProblems`, and a check in Postgres). How-often goals are capped at planned sessions.
- Library and demos: Rhys's own content and links only, https, by tier; clients never see audience rows or drafts.
- Payments: money and card/bank details only in Stripe (payment links on `buy.stripe.com`, the customer portal). Ending coaching is one step in the app (`giveNotice`, `give_notice()`), ends at period end, tells Rhys and can be withdrawn. Never make clients contact Rhys to end it (D-33). The prototype charges nothing and must say so.
- Proof (`/rhys/proof`, `domain/engagement/proof.ts`, `server/live/proof.ts`, `db/migrations/0016_social_proof.sql`): the app only suggests; every ask (a few words, using a win, a Google review) is tapped by Rhys. Wins come from real logged sets, worked out fresh; never bodyweight, photos, food or volume (also refused in Postgres). Nothing is usable without the client's yes (`proof_usable`), and they can change or withdraw it any time from Account; each change goes in `consent`. Answers never go in a notification. No review gating: everyone is asked for a review the same way, never filtered by stars or how happy they seem.
- Team wins and Lifting Lab (`/app/team`, `domain/engagement/team-wins.ts`, `server/live/team.ts`, `db/migrations/0023_team_wins.sql`): a win is in Team wins only because its owner added it, or said yes to Rhys using it and Rhys posted it. Other clients read it only through `team_feed()`, which returns no client id or name; no loads unless the owner shows them; never bodyweight, photos, food, volume, session counts or comparisons; no reactions, leaderboards or streaks; last 14 days, 20 at most. Taking it off, or saying no in "What Rhys can use", removes it at once (kept in `consent`, kind `team_wins`). Rhys can hide anything. "Share to Lifting Lab" (Rhys's WhatsApp community) is always the person's own tap: the phone's share sheet with the story PNG, else a `wa.me/?text=` link (it can't pick the group). Rhys's saved link is `chat.whatsapp.com` only.
- Bring a friend: referrers see counts only; reward after the friend's first payment plus 14 days; no self-referrals, same card or returning clients.
- WhatsApp is a wa.me link only. No WhatsApp Business API, and nothing health-related goes through WhatsApp.
- Toasts (`useToast()`) confirm things the person did. They never block input.

## Live mode (`RDH_MODE=live`)
- One build, two modes. Demo routes (`/client`, `/coach`, `/login`, `/join`) redirect away in live mode; live routes (`/app`, `/rhys`, `/signin`, `/setup`, `/invite`, `/api`) 404 in demo mode (`src/proxy.ts`).
- Live routes and everything they import must never import `src/prototype` (enforced by `src/server/__tests__/live-imports.test.ts`). Shared screens take their data as props (`WorkoutSource`, `CheckInFormProps`, `CoachSetup({live|demo})`).
- Every query goes through `asUser` (role `app_rw`, RLS forced) unless it's auth plumbing (`asLogin`). Never widen `asLogin` to app data.
- The phone sends each outbox op with the full session snapshot; the server upserts by `device_rev` and dedupes by op id. 422 means refused for good, 401/5xx are retried.
- From Rhys PDFs: stored under `MEDIA_DIR/pdf`, served by `/api/files/[id]` only if RLS lets the person see the row; uploads go through `/api/rhys/files`. `FromRhysView`, `RoadmapView`, `RoadmapEditorView`, `BookView`, `CoachBookingsView`, `CardioView`, `GoalsView`, `CoachGoalsView`, `LibraryView`, `CoachLibraryView`, `MealPlanView`, `MealPlanEditorView`, `RemindersView` and `CoachAutomationsView` are shared by demo and live.
- Photos: magic-byte checked, stored with random names under `MEDIA_DIR` (0600), served `private, no-store` with a sandbox CSP; Rhys viewing one writes `audit_log`.
- Exercise clips (`server/live/clips.ts`): Rhys uploads a phone video to `/api/rhys/clips`; it is streamed to disk, magic-byte checked, and re-encoded by ffmpeg (in the Docker image) to a silent H.264 MP4, max 20s, long edge 960, all metadata stripped. Only the re-encoded file is kept (`media.kind = exercise_demo`, `coach_id` set). Served by `/api/clips/[id]` with Range support to Rhys and his own clients (RLS). Clients tap to play; nothing autoplays.
- Exercise spreadsheets: `domain/training/exercise-csv.ts` previews a CSV against the library by name (blank cells keep what is there); `importExercises` saves all rows or none. Upload routes skip the proxy (it cuts bodies off at 10MB), so they check live mode themselves.
- Bringing clients across (`/rhys/clients`, `domain/coaching/client-import.ts`): Rhys uploads a CSV, sees every row, picks a tier per package and unticks anyone. Clients are added as invited and nobody's emailed. Weights only go in through `import_weight()` (coach only, client not joined yet, 25–350 kg, never over a logged day); stone or pounds are left out, never converted. The client list itself is real data and never goes in git.
- Rhys's Today (`/rhys`, `server/live/today.ts`) is worked out fresh each time, never stored. Client actions that Rhys hears about (bookings, cancellations, goal suggestions) go through `notifyCoach()`, which acts as Rhys only after checking the client is Rhys's.
- Reminders: `/api/cron/tick` (Bearer `CRON_SECRET`, called by the compose `cron` container) runs `runTick()`; sends are written once by `record_notification()` before anything goes out. `public/sw.js` only shows notifications; it caches nothing.
- Deploy: `Dockerfile` plus `deploy/homelab/` (compose, init roles, encrypted backups, tunnel, runbook). Load test: `scripts/stress-live.mjs` (refuses non-test databases).

## Design rules
- Warm neutrals with a soft blue accent, in light (default) and dark themes. Never black and gold. Use tokens only (`--bg`, `--raise`, `--ink`, `--muted`, `--accent` for fills, `--accent-ink` for text/strokes, `--on-accent`, `--warm`, `--paper`). Blue means action or earned only. Paper for reading. Fonts are Bebas Neue and Supreme. See `docs/03-design-system.md`.
- Every screen must work in both themes; `THEME=dark node scripts/review-shots.mjs` checks it.
- No purple, no gradients, no glass, no big rounded cards. Use hairlines and 3–12px radii.
- Motion comes only from `src/lib/motion/tokens.ts`. Nothing moves on its own. Celebrations never block input.
- Copy is in Rhys's voice: plain, short, British, contractions, no hype, no "not X, but Y". Refer to Rhys by name, never a gendered pronoun. See the copy voice section in `docs/03-design-system.md`.
- Haptics and sound go only through `useFeedback().emit(kind)`, called synchronously inside the gesture.

## Code map
- `src/domain/`: pure, tested logic (volume, PRs, progression, macros, consistency, comparisons, time fit, load calculator, demo links, tiers and check-in/habit plans in `coaching/plans.ts`, roadmaps in `coaching/roadmap.ts` (finished weeks built from logs in `coaching/roadmap-weeks.ts`), meal plans in `nutrition/meal-plans.ts`, exercise swaps in `training/swaps.ts`, announcements/files/wins in `coaching/broadcasts.ts`, progress in `engagement/progress.ts`, session highlights in `engagement/highlights.ts`, onboarding and invites in `coaching/onboarding.ts`, reminders and Rhys's morning list in `coaching/automations.ts`, bookings in `coaching/booking.ts`, cardio and goals in `engagement/{cardio,goals}.ts`, the library in `content/library.ts`, plans, payments, referrals and WhatsApp links in `business/billing.ts`)
- `src/lib/offline/`: Dexie outbox and sync, workout store, check-in store. `src/lib/feedback/`: haptics. `src/lib/motion/`: tokens. `src/lib/theme.ts`: theme boot and switching.
- `src/components/{client,coach,motion,feedback,brand,theme}`
- `src/prototype/library.ts`: synthetic exercise library and Rhys's starting swap picks.
- `src/domain/coaching/roadmap.ts` (phases, aims, on-track status) and `src/domain/nutrition/{meal-plans,foods}.ts` (totals, targets, swaps, label checks). `src/prototype/plans.ts` has demo roadmaps, weekly data and Jamie's meal plan; `plans-store.ts` keeps edits in localStorage.
- `src/prototype/from-rhys.ts`: placeholder announcements, PDFs (built by `demo-pdf.ts`), goals and timeline. `from-rhys-store.ts` keeps them in localStorage and PDFs in IndexedDB.
- `src/prototype/coach-setup.ts`: starter tiers, questions and habits (placeholders). `setup-store.ts` keeps them in localStorage for the prototype only.
- `src/prototype/{booking,extras,content,business,activity}-store.ts`: demo bookings, cardio and goals, library and demo links, plans/payments/referrals, and the client's done-it list, all in localStorage.
- `docs/13-other-apps.md`: what was taken from other coaching apps and what was left out.
- `db/schema.sql` + `db/migrations/*.sql`: applied in order by `scripts/migrate.mjs` (checksummed; never edit an applied file).
- `src/server/`: `db.ts` (asUser/asLogin), `auth.ts` (sessions, TOTP, invites, codes, email sign-in links, client passkeys via SimpleWebAuthn; `passkey` and `webauthn_challenge` are login-role only), `email.ts` (Resend; invite and sign-in emails only, never health data; off without `RESEND_API_KEY`), `live/` (client and coach data, media, `from-rhys.ts` for announcements, PDFs and wins, `roadmap.ts` for phases and live status, `booking.ts` for the diary and booking through Postgres, `goals.ts` for extra cardio and goals, `library.ts` for Rhys's library by tier, `meals.ts` for meal plans, label foods and swaps, `reminders.ts` for automations, the tick and event notifications), `push.ts` (Web Push with our VAPID keys), `actions/` (server actions), `http/guard.ts`. `src/components/live/`: live-only screens.
- `legacy/`: the old Vite prototype. It contains a hard-coded PIN and a Supabase key. Do not build on it.

## Commands
- `npm test` runs Vitest. `npm run e2e` runs Playwright (projects `mobile`, `desktop`; set `BASE=` to reuse a running server).
- `npx tsc --noEmit` type-checks.
- DB tests: `TEST_DATABASE_URL=postgresql://postgres@localhost:5433/postgres npx vitest run src/server` (makes its own database). Live e2e: `SETUP_TOKEN=... LIVE_BASE=http://localhost:3200 npx playwright test --project live` against an empty database (`scripts/live-local.sh`).
- Supreme fonts are ITF licensed and gitignored. Run `scripts/sync-brand-fonts.sh` with the website repo checked out alongside this one.
