# 12 · Training, check-ins, roadmaps, meal plans, onboarding, highlights and reminders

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

## 11. Logins and onboarding

**Logins.** Every client has their own account and only ever sees their own things (RLS, doc 04). Nobody signs up on their own:
1. Rhys makes the client.
2. Rhys makes an invite link in `/coach/onboarding`.
3. The client opens it (`/join/…`), taps **Set up Face ID or fingerprint** (or picks email links instead), and lands on Start here.

After that they sign in at `/login` with Face ID or fingerprint, or a one-time email link. Clients never have a password. Links work once and run out after 7 days, and a new link kills the old one. Security details are in doc 05. **In the prototype nothing is real:** no account is made and no email is sent, and both screens say so.

**Start here (`/client/start`).** One step at a time, in very plain words, with big buttons. Every step has **Later**, and nothing can go wrong. The default steps:

| Step | What happens |
|---|---|
| Watch this first | Rhys's general welcome video (on the step, everyone gets it), then a personal one just for this client, and a personal line from Rhys. Loom, YouTube or Vimeo, each loads only on tap |
| Tell us your name | Name and kg or lb |
| Put the app on your phone | The right three steps for iPhone or Android, or an **Install now** button where the phone offers one. It's skipped if they're already in the installed app |
| Turn on reminders | Asks the phone for permission from a tap (never on its own). On iPhone it says to add the app to the home screen first, because iPhones only allow notifications from home-screen apps |
| Have a look round | A tour of Today: a ring goes round each part in turn, with one line on what it does (today, the plan, numbers, habits, then each tab). The page can't be tapped by accident during it. Esc or **Skip tour** ends it |
| Log a practice set | A pretend set with the real buttons and the real haptic. Nothing is saved |
| Your check-in day | From their tier's live check-in: the day, how many questions, photos, and that Rhys reads every one |

Until they're done, Today shows a **Start here · 2 of 7** card. If it stalls for 2 days they get one nudge, and a second 2 days later at most (section 13).

**Rhys's side (`/coach/onboarding`).**
- **Clients:** who's invited, who's joined, how far each has got, with the date each step was done. For each client:
  - make or remake the invite link and copy it
  - add a personal video just for them (Loom, YouTube or Vimeo; anything else is refused in plain English). The general one goes on the "Watch this first" step and everyone gets it
  - write the line that shows with it
  - **See it as Jamie** opens the client view
- **Steps for everyone:** reorder the steps, switch built-in ones off, edit the words (160 characters max, one thing per step), add a video to any step, or add your own ("Book your first call"). Changes show straight away for anyone who hasn't done that step yet.

**Logic:** `src/domain/coaching/onboarding.ts`. The prototype keeps it in localStorage (`src/prototype/onboarding-store.ts`). The demo codes there aren't secrets.

## 12. What today showed (end of every session)

Below the PRs on the completion screen is a short list of true, good things about the session, so even a rough day ends on something real. Every line comes from logged sets (`src/domain/engagement/highlights.ts`, 11 tests). Up to four lines, in this order:

1. **Target hit:** a target Rhys set, hit for the first time ("You hit Rhys's target: Incline Smith 85kg for 6").
2. **Beat last time:** set by set against last session, more reps at the same weight or more weight for the same reps ("beat last time on 2 of 3 sets: 32.5kg × 12, last time 32.5kg × 11"). Lifts that set a PR are left to the PR section.
3. **On course:** a projection to Rhys's target, e.g. "around week 9 of Growth block 2 (26 Dec)". It only appears when the trend is rising over 3+ sessions and 6+ weeks, uses the last 9 months, never assumes more than 1% a week on the estimated max, and gives up if it's over a year out. Worded as "at the rate you're going", never a promise.
4. **Since you started:** the biggest change on a lift done today, as real sets ("22kg × 10 in Sept 2025. 30kg × 10 now.").
5. **Held it:** matched last time exactly.
6. **Close to your best:** on a day with nothing above, the set closest to their best ever, if it's within 10%.
7. **All in:** every planned set done. **Short on time:** they used a shorter version and still trained. **This week:** "Session 3 of 4" or "Week done".
8. **Showed up:** if there's under two things to say. It's always true.

**Never:** extra volume, extra sessions, bodyweight or a lower weight. Technique sets and warm-ups don't count. There are no made-up compliments.

## 13. Reminders and automations

Rhys decides what goes out on its own, when, and in what words (`/coach/automations`). Clients see what's been sent and their own settings under the bell on Today (`/client/reminders`). Logic: `src/domain/coaching/automations.ts` (18 tests).

**To clients, on a schedule** (default time in brackets):

| Reminder | When | On by default |
|---|---|---|
| Check-in tomorrow | The evening before their tier's check-in day (19:00) | Yes |
| Check-in day | On the day, if it's not in (09:00). Clients can't turn this one off | Yes |
| Check-in still open | The day after, if it's still not in (10:00). Once | Yes |
| Training day | Days with a session planned, if it's not done (08:00). Never on rest days | Yes |
| Habits | If some of today's habits aren't ticked (20:00) | No |
| Finish setting up | Start here not finished and nothing done for 2 days (18:00). Twice at most | Yes |

**To clients, when Rhys does something:** a check-in reply, an announcement/file/win reaching them, a new programme, meal plan or roadmap.

**To Rhys:** one morning notification (08:30) listing everyone who needs him, never one per client:
- check-in late (the day after it was due)
- gone quiet (no session for 5 days)
- stuck getting started (invite not opened, or Start here untouched, for 3 days)
- phase ending within 10 days with nothing planned after it

Rhys can switch each one off and change the days.

**Rules that always apply, whatever's switched on:**
- At most 2 scheduled reminders a day per client. When there are more, check-in ones win. What Rhys sends himself doesn't count.
- Nothing in the client's quiet hours (21:30 to 07:30 unless they change it). A reminder that would land then is dropped, not saved up.
- Paused clients get nothing automatic. Clients who haven't joined get nothing in the app. People still on Start here get only the nudge.
- Never asks for extra sessions or more volume, and no streak threats. The wording check refuses "streak", "don't miss" and "last chance".
- No health data in the words: weights, kcal and macros are refused, because notifications show on the lock screen. Placeholders come from a fixed list: `{first}`, `{day}`, `{minutes}`, `{session}`, `{step}`, `{left}`, `{what}`, `{count}`.
- A reminder with a wording problem is held back until it's fixed, so a half-typed edit never goes out.
- Each one goes by notification if the person allowed it on their phone. Otherwise it goes by email where Rhys ticked "email it", or it just waits in the app's list.
- Clients can switch off anything except check-in day, and set their own quiet hours.

**Phase 1 (not built yet):**
- A Vercel cron every 15 minutes runs `dueNow` for each client in their own time zone.
- Each send is written to `notification` with a dedupe key, so a cron that fires twice sends once.
- Notifications go by Web Push with VAPID keys (free) and email by Resend (free tier).
- Tables: `automation`, `notification_pref`, `push_subscription`, `notification` (doc 04).

**In the prototype nothing is sent.** The phone's permission is real and is saved, and the screen says nothing is sent yet. The client's list shows what the rules would have sent this week.

## 14. Booking, cardio, goals, the library, payments and bring a friend

Ideas taken from Everfit, HubFit, Trainerize, TrueCoach and 1Fit, and what was left out on purpose, are in [doc 13](13-other-apps.md).

### Booking sessions (`/client/book`, `/coach/bookings`)
Logic: `src/domain/coaching/booking.ts` (10 tests).
- Rhys sets weekly hours and the session types. Each type has a length, how much notice it needs, a cancel window, how many a client can have a week, and which tiers can book it. The demo has a 60-minute PT session and a 20-minute video call.
- Clients pick a day and see every slot as free, yours, taken, not available (greyed out) or too soon. A taken slot never says who has it. In Phase 1 the server only hands clients busy times (`busy_times()`), never other people's bookings.
- Rhys can grey out one slot or a whole day, with a note only Rhys sees. Greying out never cancels a booking that's already there; Rhys sees the clash and sorts it with the client.
- Rhys is in one place at a time, so a booking of any type takes every slot it overlaps.
- Clients can cancel up to the cancel window. Inside it, it's a message to Rhys.
- Two people can't book the same time. In Phase 1 Postgres refuses the second one (an exclusion constraint), so it holds even if two phones tap at once.

### Cardio outside the plan (`/client/cardio`)
Logic: `src/domain/engagement/cardio.ts`.
- Walk, run, bike, row, swim, class, sport or other, with minutes and how hard it felt ("Easy, could chat" to "Very hard").
- It counts toward Rhys's weekly cardio target, if there is one, up to the target. Going over earns nothing extra: the bar stops at 100% and the words stay the same.
- Way over the target (1.5× and at least an hour more) is flagged to Rhys on `/coach/goals`, never to the client.
- 5 to 300 minutes, no future dates, and at most a week back.

### Goals and the route to each (`/client/goals`, `/coach/goals`)
Logic: `src/domain/engagement/goals.ts` (13 tests with cardio).
- Kinds: a lift, how often they train, an event ("feel good on holiday"), or something else.
- Clients can propose a goal. It goes to Rhys, who agrees it (with a note) or changes it. Rhys's own goals show as set by Rhys.
- **Lift goals are mapped from their own sets.** The app takes their best sets over the last 26 weeks (12 reps or fewer, at least 3 of them), works out how fast they're actually moving, and keeps that between 0.25% and 1% a week. With too little data it uses 0.5%. From that comes "% there", "at your rate, about March", a milestone every 4 weeks and a chart of real sets with the target and the projection. A date sooner than that rate allows is called a stretch, plainly.
- How-often goals are capped at the planned sessions. "Train 6 days" when 4 are planned isn't accepted.
- Event goals show the roadmap phases between now and the date.
- **Weight goals aren't goals here.** Any goal that mentions kg, stone, weight, body fat, losing or dropping is refused (in the app and in Postgres), and the client is told weight stays between them and Rhys in the check-in. Bodyweight sits on the roadmap, where Rhys decides who sees it.

### Progress, with real numbers
`/client/progress` now opens with "This block so far" (sessions done out of planned, never above planned), a plain comparison for the biggest lift ("You've added more than a bag of cement to the bar since you started"), and "% there" for each of Rhys's targets with the chart on the first. Every number comes from logged sets.

### Exercises and the library (`/client/exercises`, `/client/library`, `/coach/content`)
Logic: `src/domain/content/library.ts`.
- **Exercises:** search or pick a body part, then open one for the demo (on tap), the cues and their own best set.
- **Demos:** Rhys pastes one link per exercise (`/coach/content?tab=demos`). It shows in the workout and in Exercises. Your own YouTube, Vimeo, Loom or video file; https only.
- **Library:** short reads, videos and links in six groups (Start here, Training, Food, Mindset, Recipes, Life stuff). Each item goes to every tier or to the tiers Rhys ticks. Clients only see what's aimed at their tier and never what others get. Drafts stay hidden. The six starter items are placeholders.
- PDFs stay in Announcements & files.

### Plan & payments (`/client/billing`, `/coach/business`)
Logic: `src/domain/business/billing.ts` (9 tests).
- Clients see their plan, the next payment, the card or Direct Debit it comes from, and past payments.
- **Change card or bank details** opens Stripe's own secure page (the customer portal, or Stripe Checkout for a new Direct Debit if the portal can't; see D-34). Card and bank details go to Stripe, never to the app or to Rhys. In the prototype it says nothing's connected and opens nothing.
- **Ending coaching:** one step in the app, with an optional reason. Notice is one month: it ends at the end of the first paid month that's at least a month away (or a calendar month on if the app has no billing date), and the date shows before and after they tap. Rhys is told straight away, and the client can change their mind until then. Cancel is switched off in Stripe's portal, so every ending comes through the app where Rhys sees it. Making clients message Rhys to end it isn't built; see D-33 for why.
- Rhys's page has monthly takings, Stripe fees, failed payments, notices, every client's plan, a price and a Stripe payment link per tier (the app adds the client's id so the payment lands on the right person), and what Rhys keeps after fees on card and on Direct Debit.
- Prices are placeholders: change them on the page.

### Bring a friend (`/client/refer`)
- Each client gets a code and a link. The friend gets 25% off their first month and the client gets 25% off one month. Rhys can change both or switch it off.
- The client's reward is only due once the friend has paid and their 14-day cooling-off has passed.
- Clients see counts ("2 joined, 1 reward on its way"), never names.
- Self-referrals, the same card, and people who were clients before are blocked.

### WhatsApp (`/client/message`)
A "Message Rhys on WhatsApp" button that opens a chat with Rhys's number and "Hi Rhys, it's Jamie." typed in. It's a plain wa.me link: free, nothing to connect, no messages pass through the app. The page also says what goes where: check-ins and photos in the app, quick questions on WhatsApp. Rhys sets the number and can hide the button.

### Connections (`/coach/integrations`)
An honest list of what can plug in and when: Stripe, video links, WhatsApp, calendars, Calendly, Mailchimp, Zapier, Apple Health and Health Connect, Garmin/Fitbit/Whoop, and WhatsApp Business messages (not advised). No connect buttons until something real sits behind them.

### Buttons and confirmations
- Filled buttons have a darker bottom edge (`--accent-edge`) that flips when pressed. Outline buttons have a hairline edge that does the same. They look and feel like buttons.
- After something's done (booked, logged, sent, notice given) a short note slides up from the bottom and goes after a few seconds. It never blocks the screen. Tapping it dismisses it.
- Things clients did also show on their bell list.

### In the prototype
Nothing is charged, booked for real or sent. Stripe, the calendar and WhatsApp aren't connected. All of it is kept in this browser (`booking-store`, `extras-store`, `content-store`, `business-store`), and every coach page has **Reset demo**.

## What is deliberately not here yet

- Coach-side review of check-ins (photo compare, previous answers side by side). Planned for phase 4 of the implementation plan.
- Video check-ins. The `checkin_video` kind exists in the schema; upload size and cost are decided first.
- Rhys writing a lift goal from scratch on the client panel. Clients can propose goals and Rhys agrees them on `/coach/goals`; the target numbers on Progress still come from the fixtures.
- Real payments, the Stripe portal and webhooks, calendar sync, and uploading demo clips from a phone (Phase 1).
- Recipes built from sourced foods, a shopping list from the plan, and clients searching foods to log. See D-9 and D-23.
- Roadmap status feeding the coach queue ("3 clients need a look"). The logic is there; the queue is Phase 1.
- Emailing invites from the app, and real accounts. Both need Phase 1 (Better Auth, Resend). Until then Rhys copies the link into a message.
- Sending for real: the cron, Web Push and Resend (Phase 1).
- Custom automations of Rhys's own ("two days after a PR, send…"). The built-in ones cover the brief; custom ones need a rule builder and more guard rails.
- Read receipts for Rhys ("seen by 9 of 12") and push notifications for announcements. See D-20.
