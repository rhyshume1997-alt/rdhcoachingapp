# 04 · Database design

Draft DDL: [`db/schema.sql`](../db/schema.sql). It is not applied anywhere. Postgres 17, London region, accessed only from the server through Drizzle.

## Design rules

1. **Prescribed ≠ observed.**
   - Programmes, nutrition targets, meal plans and check-in forms are **versioned**. A published version is immutable.
   - To change one, the coach drafts version n+1, which can be scheduled for a future date (`effective_from`). A cron job publishes it, and the old version becomes `superseded`.
   - Clients see a human change note ("Swapped flat press for incline from Monday").
2. **Logs snapshot what they answered.**
   - `logged_set.prescription_snapshot` freezes the target reps, RIR and rest as they were.
   - History therefore stays correct after edits, and adherence can be measured against what was actually asked.
3. **Derived data is rebuildable.**
   - Personal records, achievements and weekly summaries are computed by `src/domain` functions and can be regenerated from logs.
   - kcal is **never stored**. It is always 4/4/9 from macros, so the two can never disagree.
4. **Rest days are data.** `scheduled_day.kind = 'rest'` is how consistency knows a rest day is "on plan".
5. **Device-generated ids.** Sessions and sets get UUIDs on the phone, so offline logs have stable identities before the server sees them. `processed_op` makes every outbox op idempotent.
6. **Every client-owned row carries `client_id`.** This keeps RLS policies simple and fast, and makes export and deletion one query per table.

## Entity overview

| Area | Tables | Notes |
|---|---|---|
| Identity | `app_user`, `coach`, `client`, `consent`, `client_invite` (+ Better Auth tables) | `client` exists before the user accepts the invite. Invites store only a SHA-256 of the token, last ≤7 days, work once (`accept_invite`), one live per client, and clients can't read them |
| Reminders | `automation`, `notification_pref`, `push_subscription`, `notification` | Rhys's reminder rules (clients never read them); each client's settings (check-in day can't be switched off); phone push keys, readable only by their owner and the sender; what went out, with a unique dedupe key, written only by the sender |
| Onboarding | `onboarding_step`, `client_onboarding`, `client_onboarding_done` | Rhys's steps for everyone (built-in ones switch off, own ones can go; videos https only), plus a welcome video and note per client. A client reads only Rhys's enabled steps and their own welcome, and marks only their own steps done |
| Exercise library | `exercise`, `exercise_swap`, `exercise_swap_setting` | `loading` convention drives volume maths; `source` records licence; `cues`, `demo_url` (https only), `movement_pattern` and `is_compound` feed the workout screen and time fit. `movement`, `primary_muscles` and `kit` drive swaps; `exercise_swap` holds Rhys's picks in order. A swapped set is logged against the exercise done, with `substituted_from` set to the programme's |
| Prescription | `programme` → `programme_version` → `workout_template` → `workout_exercise` → `set_prescription` | One published version per programme (partial unique index). `workout_exercise.allowed_techniques` limits rest-pause/cluster; `set_prescription.technique` holds their shape |
| Calendar | `scheduled_day` | Training / rest / deload / off |
| Observation | `workout_session`, `logged_set`, `processed_op`, `client_exercise_note` | Session per workout; sets snapshot prescription; `adapted_plan` keeps the short-on-time version trained; technique sets (`restpause`, `cluster`) count for volume, never records |
| Derived | `personal_record`, `achievement` | Rebuildable |
| Nutrition | `nutrition_target_version`, `nutrition_day_target`, `nutrition_log`, `food`, `meal_plan_version`, `meal`, `meal_item`, `meal_swap` | Macros in 5g steps (check constraint). `food.source` is `CoFID 2021` (shared, written only by the migration) or `label` (owned by a coach, must add up). `food_group` keeps swaps like for like. One draft and one live plan per client; meals are per `day_type`. A client reads only the live plan and writes only their own swaps inside it |
| Tiers | `coaching_tier`, `client.tier_id` | Rhys's levels (e.g. Level 1/2/3). A client is on one tier, which decides their check-in and habits |
| Body / habits | `body_metric`, `habit_plan_version`, `habit_log` | Habits are set per tier and versioned; a log row is per client per day per habit key |
| Check-ins | `checkin_template_version`, `checkin`, `media` | Templates are per tier and versioned (one draft and one live per tier); a check-in keeps the version it was started on, so old answers stay readable; images (`progress_photo` with `pose`, `checkin_image` with `caption`) are re-encoded on the phone, so no EXIF/GPS reaches the server |
| From Rhys | `announcement`, `announcement_audience`, `coach_file`, `coach_file_audience`, `coach_win`, `win_suggestion_handled`, `from_rhys_read`, `client_goal` | Audience is `all` or `listed` (tier or client rows). Clients read only what reaches them and never see audience rows. Files are PDF only (content type and ≤20MB checked in the table; magic bytes checked on upload), private R2 keys, soft-deleted. `coach_win.kind` can't be volume or bodyweight |
| Roadmap | `roadmap_phase`, `roadmap_aim`, `client.show_weight_aim` | Phases with kind, start and weeks; aims per phase. On-track status is worked out from logs, never stored. Clients read their own and never get the weight aim when Rhys has hidden it |
| Bookings | `session_type`, `session_type_tier`, `coach_hours`, `coach_block`, `booking` | Rhys's session types, weekly hours and greyed-out times (clients can't read blocks or notes). Clients never insert bookings directly: `book_session()` checks the slot grid, hours, blocks, notice, tier and weekly limit, and an exclusion constraint stops two bookings overlapping. Other clients' bookings come back as busy ranges only (`busy_times()`). Cancelling is `cancel_booking()`, outside the cancel window only |
| Cardio | `cardio_entry`, `cardio_target` | Clients log their own (5–300 minutes, up to 7 days back, never ahead). Rhys reads them and sets the weekly target; clients read their target and can't change it |
| Goals | `client_goal` | Set by Rhys or proposed by the client. Clients can't agree their own, and goals that mention weight are refused unless they're lifts |
| Content | `content_item`, `content_audience`, `exercise_demo` | Library items aimed at every tier or listed tiers (`content_reaches_me()`); clients never see audience rows or drafts. Links https only. One demo link per exercise, Rhys's only |
| Payments | `billing_customer`, `subscription_mirror`, `invoice_mirror`, `payment_link`, `coach_contact` | Copies of what Stripe says, written only by the webhook. No card or bank numbers, only the last four. Clients read their own and end coaching only through `give_notice()` / `withdraw_notice()`. Payment links must be on `buy.stripe.com`; the WhatsApp number must be a UK mobile |
| Referrals | `referral_offer`, `referral_code`, `referral` | Clients never read referral rows, only counts from `my_referral_counts()`. Self-referrals are impossible and a friend can only be referred once |
| Messaging | `message` | Thread per client; `ai_drafted` flag for transparency |
| Automation | `automation_rule`, `automation_run` | `run_key` makes each rule idempotent per period |
| Audit | `audit_log` | Append-only; who viewed or exported what |

Booking, cardio, goals, content, payment and referral policies were checked on PGlite (55 checks): two clients can't take the same slot, even when Rhys books it; weekly limits, hours, greyed-out times, notice and tiers hold; clients see other bookings as busy ranges only and can't read Rhys's blocks; cardio can't be logged for someone else, 10 days back, or by Rhys; clients can't agree their own goals or set weight goals; each tier reads only its own library items and never the audience rows; non-https demo links and non-Stripe payment links are refused; clients can't write invoices or edit their plan, only give or withdraw their own notice; referrers get counts, never rows.

Reminder policies were checked on PGlite (24 checks): clients can't read Rhys's rules and another coach can't change them; unknown kinds and long titles are refused; a client changes only their own settings and can't switch off check-in day; Rhys reads settings but can't change them; each person reads only their own notifications (Rhys also reads Rhys's clients'); clients can't write or edit notifications, only mark their own read; a repeat dedupe key is refused; push keys are visible only to their owner, never to Rhys, https only, and nobody can register a device for someone else.

Invite and onboarding policies were checked on PGlite (21 checks): clients can't read invites; another coach can't invite Rhys's clients; invites can't last over 7 days; wrong, expired and reused tokens get nothing; a good token links the account and moves the client to `onboarding`; a client reads only Rhys's enabled steps and their own welcome note; they can mark only their own steps, only enabled ones, only Rhys's; another coach sees no progress.

## Access model

| Role | Can read | Can write |
|---|---|---|
| Client | Own rows only; published/superseded prescription versions only | Logs, body metrics, habits, check-ins, messages, own media |
| Coach | Rows of clients where `client.coach_id = coach` | Everything for own clients, including drafts and versions |
| Admin (Rhys, break-glass) | Through the coach role plus maintenance scripts run outside the app | Migrations only |

Enforcement happens in layers:
- **Server `authz` layer (primary).** Every repository function takes the session and scopes its query.
- **Postgres RLS (secondary).** `can_access_client(client_id)` is checked with `app.user_id` and `app.role` set per transaction. RLS is forced on every client-owned table.
- **Tests.** Each table gets a cross-tenant test: client A cannot read, update or delete client B's rows, through both the API and raw SQL.

## Sync contract (`POST /api/sync`)

```
request:  { ops: [{ opId, kind, sessionId, payload, createdAt }] }   // in device order
response: { results: [{ opId, status: 'applied' | 'duplicate' | 'rejected', reason? }] }
```

- The server processes ops in order, one transaction each.
  - If `op_id` is already in `processed_op`, it answers `duplicate` (success).
  - Validation failures answer `rejected` with a reason. The device parks the op and the coach sees it.
- `set.upsert` is last-write-wins per set id *within an active session*. After `session.finish`, set edits from the device are rejected, and corrections go through the coach.
- `session.replan` is rejected once the session has a completed set (the device enforces the same rule).
- `note.upsert` is keyed by exercise, last write wins; an empty body deletes.
- `media.upload` ops carry the media id only. The device asks for a presigned R2 PUT, uploads the blob, then sends the op. `checkin.submit` is accepted only when every referenced media id exists, and only once per check-in.

## Indexes and size
- Hot paths:
  - client home: today's scheduled day, the latest session, this week's nutrition logs
  - exercise history for suggestions: `logged_set (client_id, exercise_id, completed_at desc)`
  - the coach triage table: a materialised weekly summary per client, refreshed by cron
- At 50 clients this stays under ~1 GB for years. Media lives in R2, not Postgres.

## Migrations
- Drizzle migrations are committed and reviewed.
- Each migration is applied to a Neon branch (or Supabase branch) first, then promoted. Destructive changes need two steps (expand, then contract).
- Seed scripts create **synthetic data only**.
