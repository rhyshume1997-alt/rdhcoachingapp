# 12 · Short-on-time sessions, demos, calculator, notes and check-ins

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

- **Cues:** 2–4 short lines show under every exercise name in the workout, so the client doesn't need to tap anything. The info sheet repeats them as a numbered list with the approved swaps.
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

**Form:** the form is versioned (`checkin_form_version.questions` jsonb). The prototype form has:
- **Numbers.** Weight is pre-filled from the week's weigh-ins and steps from the phone.
- **How the week felt:** 1–10 scales for energy, sleep, hunger, stress and training.
- **Nutrition:** adherence.
- **In your words:** win, struggle, anything for Rhys.
- **Progress photos:** front, side and back, plus up to 6 other images with captions.

Question types are number, 1–10 scale, choice and text. Required questions have an asterisk. Pressing send with gaps scrolls to the first gap and says "Rhys needs this one".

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

## What is deliberately not here yet

- Coach-side review of check-ins (photo compare, previous answers side by side). Planned for phase 4 of the implementation plan.
- Video check-ins. The `checkin_video` kind exists in the schema; upload size and cost are decided first.
- Rhys editing the check-in form in the app. The prototype form is a fixture.
