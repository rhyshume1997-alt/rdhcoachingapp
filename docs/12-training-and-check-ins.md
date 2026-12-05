# 12 · Short-on-time sessions, demos, calculator, notes, check-ins, roadmaps and meal plans

Added after the Phase 0 review. Each feature is in the prototype with synthetic data and tests.

## 1. "How long have you got?" (time fit)

**Where:** the first screen of every workout (`/client/workout`). Mid-session, "Short on time?" in the header reopens it until the first set is logged.

**What the client sees:**
- Full session (~51 min), or 45 / 40 / 35 / 30 / 25 minutes.
- Five options, all on by default:
  - supersets
  - shorter rest
  - rest-pause
  - cluster sets
  - fewer sets
- A live estimate, and a list of exactly what changes and how many minutes each change saves.
- If even everything allowed can't fit the time, it says so plainly ("Still about 8 min over") instead of quietly cutting more.

**How it decides** (`src/domain/training/time-fit.ts`, pure and unit tested):
- **Time model:** 4s per rep, 20s set-up per set, 45s between exercises, rest after each superset round. It is simple on purpose, so Rhys can predict it.
- **Methods run in order of least change:**
  1. supersets
  2. shorter rest
  3. rest-pause
  4. clusters
  5. fewer sets

  Each method is applied one step at a time, and it stops as soon as the session fits.
- **Never touched:**
  - warm-ups
  - the top set
  - each exercise keeps at least 2 working sets
- **Supersets:**
  - Only neighbours whose movement patterns don't compete are paired (push + pull, delts + pull, and so on).
  - Heavy (top-set) exercises are never paired.
- **Shorter rest:**
  - Rest is cut by about a third.
  - Top sets keep at least 2 min, other compounds 90s, isolation 45s.
- **Rest-pause and clusters:** only on exercises Rhys has allowed them for (`workout_exercise.allowed_techniques`). The client can't switch on a technique Rhys hasn't allowed.
- **Fewer sets:** drops the last back-off or straight set where there are 3 or more.

**What is stored:** the chosen version (`SessionPlan`) is saved with the session on the device and sent in `session.start` / `session.replan`. On the server it is `workout_session.adapted_plan` (jsonb) with a generated `adapted_minutes`. Rhys sees "35-min version · 7 changes" on the session. The plan can't change once a set is logged (`replanSession` refuses), so the logged sets always match the version shown.

**Technique sets are logged as one row** (load and total reps). They count towards volume, but **never towards records** (`NOT_RECORD_ELIGIBLE` in `records.ts`). A rest-pause total of 16 reps is not an 8-rep PR.

## 2. Demos and cues

- **Cues:** 2–4 short lines show under every exercise name in the workout, so the client doesn't need to tap anything. The info sheet repeats them as a numbered list, with a button to swap if the kit's taken.
- **Demo** (`DemoPlayer`, `src/domain/content/demo.ts`):
  - It accepts YouTube, Vimeo, a direct video file, or any https link (such as a guide on rdhcoaching.com).
  - YouTube uses `youtube-nocookie.com` and is **loaded only when the client taps play**. Nothing from Google loads before then.
  - Plain links open in a new tab with `noopener`.
  - Only `https` is accepted.
- The prototype links the incline and seated presses to the existing **Form fix checklist** on rdhcoaching.com. No third-party demo media is copied or embedded ([decision D-8](08-open-decisions.md)).
- **Schema:** `exercise.demo_url`, `exercise.demo_label` (or `demo_media_id` for own uploads to R2).

## 3. Load calculator and "aim for"

- **Under each exercise:** an "Aim for 80kg × 8" line with the reason in plain words, such as "one more rep than last time", "10% under your top set" or "from your best recent set".
- **Where the suggested numbers come from**, in order:
  1. **Double progression** from the same set last time. Add a rep until the top of the range, then add the smallest increment and drop to the bottom of the range.
  2. **The calculator**, when there's no history for that set. Back-off sets are always derived from today's top set.
- **Calculator sheet:**
  - Epley with reps in reserve: `e1RM = load × (1 + (reps + RIR) / 30)`.
  - The target load for the prescribed reps and RIR is rounded **down** to the exercise's increment (2kg for dumbbells, 2.5kg otherwise).
  - It only uses sets of 12 reps or fewer, because estimates get unreliable above that.
  - Rows inside the prescribed rep range get a "Use for top set" button. That fills the next open set.
- **The client can always overwrite.**
  - Suggested values are shown lighter.
  - Anything typed is shown solid.
  - The keypad has "Use suggested" to go back.
- The calculator is a guide, not a rule, and the sheet says so. It never suggests more than the maths supports, and bodyweight lifts are tracked by reps only.

## 4. Notes

- **Exercise notes:**
  - Examples: "Seat 4, pin 3", "narrower grip felt better".
  - Saved per client per exercise (`client_exercise_note`, max 500 characters) and shown every time that exercise comes up.
  - Rhys can see them. Saving empty deletes the note.
- **Workout notes:** a free-text box at the end of every session (`workout_session.client_notes`), sent with the session.
- Both are written to the device first and queued (`note.upsert`, `session.notes`), so they work offline.

## 5. Check-ins with photos

**Where:** `/client/check-in`, from the "Weekly check-in" row on Today.

**Form:** Rhys writes it, per tier, in `/coach/setup` (section 6). The client gets the published version for their tier. Once they've started a check-in it keeps that version, even if Rhys publishes a new one halfway through the week.

Question types are number, 1–10 scale, pick one, and written. A number can be filled in for them from their weigh-ins or step count. Required questions have an asterisk. Pressing send with gaps scrolls to the first gap and says "Fill this one in". Photo slots (front, side, back) and how many other images are allowed are set per tier too.

**Drafts:**
- Every answer saves to the device (IndexedDB).
- Typing saves after 300ms, photos save straight away, and anything still pending is saved when the app is backgrounded.
- Closing the app or losing signal loses nothing.
- The header shows answered/total and "Saved on this device".

**Photos, privacy first:**
- Every image is **re-encoded on the phone** before it is stored: rotation fixed, long edge capped at 1600px, JPEG at 0.82.
  - Only pixels are copied, so **EXIF, including GPS location, never leaves the phone**.
  - An e2e test checks the stored file has no EXIF segment.
- Photos are only seen by the client and Rhys. They're never part of a share card (`ShareCardData` has no field for them).
- **On the server:**
  - stored in the private R2 bucket under random keys
  - served through short-lived presigned URLs
  - tracked in `media` with `kind` `progress_photo` or `checkin_image`

**Sending** (`submitCheckin`):
- It queues one `media.upload` per image, then one `checkin.submit`.
- It is idempotent: a second tap or a retry can't send twice.
- After sending the draft is locked, and the sent screen says so plainly.
- The push notification Rhys's reply triggers carries no health details.

## 6. Questions and habits per tier (coach)

**Where:** `/coach/setup`, "Questions & habits" in the coach rail (or ⌘K, "Edit check-in questions").

**Tiers:**
- Rhys names the tiers and moves clients between them. There are six: The Foundation, The Standard, The Performer, The Athlete, The Prep and The Inner Circle (the last three are suggestions, all editable).
- A new tier can start blank or as a copy of another. It reaches nobody until it's published.
- A tier with clients on it can't be deleted.

**Check-in editor:** sections with a title and an optional line under it, questions inside. Each question has its wording, answer type, whether it must be answered, and type-specific bits (unit and prefill, the words under 1 and 10, the answers to pick from, a greyed-out example, small print). Reorder, delete, add. Changing the type keeps the wording.

**Habits editor:** each habit is a tick or a number with a target and unit (10,000 steps, 3 L), with an optional detail line, on chosen days. On days a habit isn't set it doesn't show, so it can't be missed. Rest days still never break anything.

**Drafts and publishing:**
- Every edit saves as a draft. Clients keep getting the live version until Rhys publishes.
- Undoing an edit back to what's live clears the draft.
- Publish shows what was added, removed and reworded, how many clients get it, and refuses with a plain reason if something's broken (a question with no wording, a pick-one with fewer than two answers, a number habit with no target).
- Publishing bumps the version. Old versions stay so old answers still make sense.
- The preview on the right is the client's own question component, so what Rhys sees is what they get.

**Logic:** `src/domain/coaching/plans.ts` (15 tests). Schema: `coaching_tier`, `checkin_template_version`, `habit_plan_version`, `client.tier_id`, with RLS so a client can only read non-draft versions for their own tier (checked on PGlite).

**Prototype only:** the setup is kept in the browser's localStorage (`src/prototype/setup-store.ts`) so the coach and client screens can talk to each other without a server. "Reset demo" puts the starter tiers back. In Phase 1 this is the API and the tables above.

## 7. Swaps when the kit's taken

**Where:** **Swap** under every exercise in the workout (and "Kit taken? Swap it" in the info sheet). Rhys sets the picks at `/coach/library`.

**What the client gets:**
- Rhys's picks first, in Rhys's order. For a barbell back squat that's hack squat, pendulum squat, then leg press.
- Then, unless Rhys has switched it off for that exercise, anything else in the library with the same movement and at least one of the same main muscles. Belt squat, Smith squat and goblet squat come up for a squat. Nothing that trains something else ever shows.
- Suggestions on the same kit are left out, because that's the thing that's taken. Rhys's own picks always show (a gym can have two cable stacks).
- Each option says when they last did it ("Last time 32kg × 9") or "Not done it before".

**What happens on a swap:**
- Sets, reps, RIR and rest stay as written. Cues, demo, notes and the calculator switch to the new exercise.
- Targets come from the last time they did that exercise, never from the original. Smith press at 80kg means nothing on dumbbells.
- Never done it? The weight shows as **?**, the aim line says "First time" and the button says **Add weight**. It won't log a made-up 0kg.
- Only the sets still to do change. If they've already logged sets, those stay as the original ("Your 1 logged set stays as Incline Smith Press").
- PRs and volume count against the exercise actually done, from that exercise's own history.
- It's saved on the phone and queued (`session.swap`), so it works offline and Rhys sees it on the log. They can swap back until the sets are done.
- On a short-on-time day where the sets left use rest-pause or clusters, only exercises Rhys allows that technique on are offered, and the sheet says why.

**Coach side (`/coach/library`):** exercises grouped by movement. For each one Rhys picks the swaps, puts them in order, and decides whether the app suggests others. The "add a pick" list only offers exercises that hit the same main muscles, same movement first. The right-hand panel shows exactly what a client will see. Changes are live straight away (no publish step: a swap list is low risk and it's annoying to forget to publish one).

**Logic:** `src/domain/training/swaps.ts` (9 tests). Library and Rhys's starting picks: `src/prototype/library.ts` (synthetic, cues in our own words, no copied media). Prototype keeps Rhys's picks in localStorage, like the question builder.

## 8. From Rhys: announcements, PDFs, wins and progress

The point of this section is that clients keep feeling Rhys in the app between check-ins, and can see how far they've come. It's all things Rhys sends or sets. The app only suggests; nothing goes out on its own.

**Announcements (`/coach/updates`).** Rhys writes a title and a message and picks who gets it: everyone, one or more tiers, or chosen clients. The send button says how many people it reaches ("Send to 5 clients"). A PDF can go with it, and it can be pinned. A pinned or unread announcement sits at the top of the client's Today screen until they open it. After that it lives on the **Coach** tab (`/client/coach`). Rhys can unpin or take down anything already sent. Problems are in plain English ("Nobody's in that audience. Pick a tier or some clients.").

**PDFs.** Rhys uploads a PDF and names it, adds an optional note and picks who can open it. The app checks the first bytes say `%PDF-`, so the file name doesn't decide. It also caps the size at 20MB. A file sent with an announcement opens for whoever got the announcement. Clients open files in the phone's own PDF viewer from a blob, never as a page inside the app, so nothing in a file can run in the app. Removing a file stops it opening straight away and unlinks it from any announcement. In Phase 1 files live in the private R2 bucket and are served through short-lived signed URLs after an RLS check.

**Wins worth a message.** The coach screen suggests short messages from each client's own logs:
- a new PR
- a sessions milestone (25, 50, 100, 150…)
- weeks on plan in a row (4, 8, 12, 26, 52)
- a main lift that's up at least 10% since they started

Each one is pre-written in Rhys's voice and quotes the real sets ("from 105kg × 8 to 140kg × 8"), the same numbers the client sees on Progress. Rhys edits it, then sends or skips. Either way it doesn't come back. Wins land on the client's Coach tab, and the newest one shows at the top of Progress.

**Progress (`/client/progress`).**
- **Since you started:** sessions, weeks with Rhys, and how many main lifts are up.
- **Then and now:** for each main lift, the client's best set in their first two weeks against their best in the last four, shown as real sets with a percentage. Reps count (Epley, ≤12 reps), so 8 reps at the same weight beats 6.
- **What Rhys is aiming you at:** goals Rhys sets per client ("Incline Smith 85kg for 6"), with a bar and "5kg to go".
- **The next sessions milestone:** "Rest days never count against you."
- **A timeline:** started, phases finished, milestones, big PRs.

**What it deliberately doesn't do (from the brief):**
- No wins or milestones for training more than planned, extra volume or a lower bodyweight.
- Bodyweight and photos aren't on Progress.
- Milestones are fixed and known in advance. There are no random rewards, streak counters that reset or loot-box style surprises.
- Rest days are never a gap.

The "addictive" part is meant to come from Rhys noticing things and the client seeing real numbers go up. It doesn't come from the app nagging.

**Logic:** `src/domain/coaching/broadcasts.ts` (audiences, who sees what, PDF checks, win suggestions) and `src/domain/engagement/progress.ts` (then and now, goals, milestones). There are 12 tests in `broadcasts-progress.test.ts`. The prototype keeps it in localStorage, and PDFs in IndexedDB (`rdh-demo-files`). Starter announcements, PDFs, goals and timeline are synthetic placeholders in `src/prototype/from-rhys.ts`.

## 9. Roadmaps: is it working?

Rhys plans each client's year as phases (fat loss, diet break, maintenance, growth, prep, recovery), each with a start date, a length in weeks and a line on what it's for. Each phase has aims, and the app checks them against what the client has actually logged.

| Aim | On track | Close | Off track |
|---|---|---|---|
| Planned sessions | 90%+ of what was planned | 75–89% | under 75% |
| Days on their numbers | at or above Rhys's days a week | one day short | more than that |
| Daily steps | 95%+ of the aim | 80–94% | under 80% |
| Weight trend (needs 3 weeks of weigh-ins) | inside the planned % of bodyweight a week | within 0.15% a week of the range | further out, including dropping faster than planned |
| Check-ins | all in | one missed | more |
| A lift | on pace for the target by the end of the phase (estimated 1RM, ≤12-rep sets) | a bit behind | well behind |

**Rules:**
- It's judged on the last two full weeks, so one off day changes nothing.
- Nothing is judged in the first two weeks of a phase ("Too early to tell").
- Sessions are capped at the number planned. Training extra never counts for more.
- Weight dropping faster than planned is off track, and the copy says so. It's never praised.
- Rhys can hide the weight aim per client. It's then filtered out in Postgres for that client (`roadmap_aim` policy), not just hidden on screen.
- Status colours are calm (on), muted (close) and attention (off). Blue stays for actions.

**Client (`/client/roadmap`).** Opens from the phase strip on Today. It shows the current phase with "week 6 of 16", an overall line (On track / Mostly on track / Needs a look / Too early to tell), each aim with the number behind it and one line in Rhys's voice ("About 1,300 short a day. A 15 minute walk covers it."), then every phase, done, now and next.

**Coach (`/coach/plans`).** Pick a client. The status panel at the top shows the same assessment, with the weight aim marked if it's hidden from the client. Below it Rhys edits phases (name, type, start, weeks, what it's for), opens a phase to set its aims, adds or removes phases, and gets told if two overlap ("Mini cut runs into Growth block 3."). A client with no roadmap gets a **Start a roadmap** button with sensible aims for the phase type.

**Logic:** `src/domain/coaching/roadmap.ts`. Demo roadmaps for Jamie (on The Standard, mostly on track) and Callum (needs a look) are in `src/prototype/plans.ts`.

## 10. Meal plans

Rhys builds each client a plan for training days and rest days. Every food comes from CoFID 2021 (the UK government's food composition data) or from a packet label Rhys types in. Nothing is typed from memory.

**Coach (`/coach/plans?tab=meals`).**
- Meals with a name and time; each item is a food and grams, showing its macros and its CoFID code.
- The day's totals sit against the client's targets, with "Within range" or "14g under" per macro. Tolerance is ±10g protein, ±15g carbs and ±5g fat.
- **Copy rest day / training day** copies the other day's meals to start from.
- Edits save as a draft. The client keeps the live version until Rhys publishes. Publishing shows problems first: a missing food or 0g blocks it; being off target is a warning Rhys can publish past.
- **Add a food from a label** for branded things CoFID doesn't have, like whey. The calories must roughly add up from the macros (4/4/9, within 15% or 20 kcal), and the product must be named, so a typo can't get into a plan. The same check is in the database.
- The client's swaps are listed so Rhys can see what they actually eat.

**Client (`/client/food`, the Food tab).** The plan for training or rest day, totals against their numbers and each meal's items. **Swap** on an item lists foods from the same group with the amount worked out so the main macro stays the same (protein for protein foods, carbs for carbs, fat for fats; veg is gram for gram). It rounds to 5g and shows what else changes ("+3g protein, −2g fat · +12 kcal"). A swap stays until the client goes **Back to Rhys's plan**.

**Data:** `scripts/cofid-extract.py` pulls 60 foods from the CoFID 2021 spreadsheet into `src/data/cofid-foods.json`, with the file's sha256. "Tr" (trace) is stored as 0 and noted; a food with "N" (not measured) for a main macro is refused. Logic is in `src/domain/nutrition/meal-plans.ts` and `foods.ts`. Jamie's demo plan lands within tolerance on both days.

## What is deliberately not here yet

- Coach-side review of check-ins (photo compare, previous answers side by side). Planned for phase 4 of the implementation plan.
- Video check-ins. The `checkin_video` kind exists in the schema; upload size and cost are decided first.
- Setting goals from the coach side. The table (`client_goal`) and the client view are built; in the prototype the goals are fixed. They'll go on the client panel in Phase 1.
- Recipes built from sourced foods, a shopping list from the plan, and clients searching foods to log. See D-9 and D-23.
- Roadmap status feeding the coach queue ("3 clients need a look"). The logic is there; the queue is Phase 1.
- Read receipts for Rhys ("seen by 9 of 12") and push notifications for announcements. See D-20.
