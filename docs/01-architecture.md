# 01 · Product architecture and decisions

Status: **proposed, awaiting approval** (Phase 0). Nothing has been provisioned, deployed or paid for.

## 1. Shape of the system

One codebase, one backend, two experiences:

| Surface | Who | Form factor | Route prefix |
|---|---|---|---|
| Coach workspace | Rhys (and a future assistant coach) | Desktop first, keyboard driven, dense | `/coach` |
| Client app | Paying clients (25–50 now) | Installed mobile PWA, offline-safe, thumb-reachable | `/client` (the start URL of the PWA) |

```
 iPhone / Android (installed PWA)          Desktop browser
 ┌───────────────────────────────┐         ┌──────────────────────┐
 │ Client UI (React, motion)     │         │ Coach UI             │
 │ Feedback service (haptics)    │         │ (same design system) │
 │ Dexie: session snapshot +     │         └──────────┬───────────┘
 │ outbox (idempotent ops)       │                    │
 │ Service worker (shell cache)  │                    │
 └──────────────┬────────────────┘                    │
                │ HTTPS, session cookie (HttpOnly)    │
        ┌───────▼─────────────────────────────────────▼────────┐
        │ Next.js 16 on Vercel (London region functions)       │
        │  · Route handlers / server actions                   │
        │  · Authorisation layer: every query is scoped by     │
        │    the signed-in user's role + coach/client link      │
        │  · /api/sync: accepts outbox ops, dedupes on opId     │
        │  · Cron (Vercel): scheduled publishes, reminders,     │
        │    weekly summaries, retention jobs                   │
        └───────┬───────────────────────┬──────────────┬───────┘
                │ Drizzle (pooled)      │ S3 API       │ HTTPS
        ┌───────▼───────────┐  ┌────────▼────────┐ ┌───▼──────┐
        │ Postgres (London) │  │ R2 private      │ │ Resend   │
        │ RLS as 2nd guard  │  │ bucket, signed  │ │ (email)  │
        │ PITR 7 days       │  │ URLs only       │ └──────────┘
        └───────────────────┘  └─────────────────┘
```

### Principles

1. **The server is the authority. The device is a durable outbox.** The client writes locally first so the UI never waits on the network in the gym, but the server is the system of record. IndexedDB on iOS is a cache and can be evicted ([10-datasets-and-platform-facts.md](10-datasets-and-platform-facts.md)).
2. **Authorisation in one place, enforced twice.** Every server data access goes through `authz` helpers that take the session and return a scoped query. Postgres Row Level Security repeats the same rule, so a missed check in application code still cannot leak another client's rows. Frontend visibility is never an authorisation mechanism.
3. **No admin credential leaves the server.** The browser never holds a database key, a storage key or a service role. Media uses short-lived presigned URLs minted per request after an authorisation check.
4. **Prescribed and observed data never share a row.** A programme version says what should happen. A logged set says what did happen and snapshots the prescription it answered. Coaches edit future versions and history stays true.
5. **Deterministic first.** Volume, PRs, adherence, macro maths and progression suggestions are pure functions in `src/domain`, unit tested, with no AI. Optional AI later sits behind a review step and never writes client-facing content directly.
6. **Calm by default.** Nothing animates on its own. Motion answers a client's action or marks an earned moment (see [03-design-system.md](03-design-system.md)).

## 2. Decisions (ADR style)

### ADR-001 · Framework: Next.js 16 App Router + TypeScript, single app
- **Why:** one deployable unit for coach and client, server actions keep credentials server-side, Vercel is already where Rhys hosts projects, and React has the strongest motion ecosystem (`motion`).
- **Rejected:** a separate SPA + API (two deploys, CORS, double auth surface); React Native now (app-store overhead before the product is proven; the haptics gap is handled by a later Capacitor shell instead, see ADR-007).

### ADR-002 · Database: managed Postgres in London, accessed only from the server
- **Recommended: Neon (Launch plan, usage based, `aws-eu-west-2` London) + Drizzle ORM.**
  - Pay only for what is used, which suits 25–50 clients. Scale-to-zero on idle. 7-day point-in-time restore on Launch. It is the native Postgres integration in Vercel.
  - Drizzle gives typed SQL, plain migrations, and works with RLS through `set_config` per transaction.
- **Strong runner-up: a new Supabase project inside the existing QuoteFlow Pro org.**
  - You already pay for that org, and a second Micro project adds about $10/month of compute (the Pro credit is already used by the existing projects).
  - Supabase gives Auth, Storage and RLS tooling in one place, plus daily backups. But PITR is $100/month, so the restore window would be daily snapshots only.
  - **Choose Supabase if** you would rather have one dashboard and are happy with daily backups. **Choose Neon if** you want the cheapest bill and a 7-day restore window.
- **Rejected:** Vercel Postgres (discontinued, now Neon); SQLite/Turso (fine technically, but weaker RLS story for special-category data); Firebase (document model fights versioned programmes and reporting).

### ADR-003 · Auth: Better Auth on our own Postgres
- **Coach:** email + password with **mandatory TOTP MFA**, plus a passkey. **Clients:** no password. A passkey (Face ID / fingerprint) set up from Rhys's invite link, with a one-time email link as the fallback. Invite-only: no public sign-up (updated 2026-12-05, see doc 05).
- Sessions in the database, HttpOnly + Secure + SameSite=Lax cookies, rotation on privilege change, idle timeout 30 days for clients and 12 hours for the coach.
- **Why:** free, MIT, now backed by Vercel; Auth.js tells new projects to use Better Auth. Supabase Auth is equally good if ADR-002 picks Supabase.
- **Rejected:** Clerk (MFA needs the $25/month Pro plan); rolling our own.

### ADR-004 · Media: Cloudflare R2, private bucket, presigned URLs
- Progress photos, check-in videos and exercise demos. 10 GB free, then $0.015/GB-month, **zero egress**.
- Upload: the server authorises, then returns a presigned PUT with a locked content type and size, valid for 5 minutes. Download: a presigned GET valid for 10 minutes, issued only to the client or their coach.
- Photos are stripped of EXIF (location) on the device before upload. A server worker re-encodes them and makes thumbnails.
- **Rejected:** Vercel Blob (egress cost, public by default); public buckets for anything personal (never).

### ADR-005 · Offline workout logging: Dexie outbox, idempotent sync
- **Built and tested in the prototype** (`src/lib/offline/*`, unit tests with fake-indexeddb and Playwright journeys).
- Dexie schema v2 holds `sessions` (with the chosen time-fit `plan`), `outbox`, `notes` (per exercise), `checkins` (drafts and sent) and `media` (re-encoded image blobs until uploaded).
- Op kinds: `session.start`, `session.replan`, `session.notes`, `session.finish`, `set.upsert`, `set.delete`, `note.upsert`, `checkin.submit`, `media.upload`.
- Every mutation writes the session snapshot and an outbox op in one IndexedDB transaction. Each op carries an `opId`.
  - The server stores processed `opId`s, so a retry after a lost response never duplicates a set.
  - Ops are replayed in order. Transient errors back off with jitter. Permanent rejections are parked for the coach to see, never silently dropped.
- Database per signed-in user (`rdh-offline-<userId>`), deleted on sign-out, so two people on one phone never see each other's data.
- Conflict rule: the device owns an active session until it is finished. After that, the server copy wins, and later edits are coach corrections that are versioned.

### ADR-006 · Email + notifications
- Resend free tier (3,000/month, 100/day) for auth email, weekly summaries and check-in reminders.
- **Web Push** for installed PWAs (iOS 16.4+ home-screen apps only). Permission is asked from a tap in context, never on first launch.
- Never put health data in a notification or email body. "Rhys replied to your check-in", not the reply.

### ADR-007 · Haptics: one feedback service, honest adapters
- Detail is in [06-platform-feedback.md](06-platform-feedback.md).
- In short: Android Chrome vibrates. iOS Safari and installed iPhone PWAs **have no vibration API**. On iOS 18+ a single light tick is possible from a switch control inside a tap, and that is the ceiling.
- Full iOS haptics need a native shell (Capacitor). The service already has the native adapter slot, so adding it later changes no feature code.

### ADR-008 · Scheduling and automation
- Vercel cron (now "Schedules") drives:
  - publishing programme and nutrition versions on their effective date
  - check-in reminders
  - the weekly summary
  - retention deletes
- Every job is idempotent and keyed by date, so a double fire is harmless.
- Reminders: a job every 15 minutes runs `dueNow` (`src/domain/coaching/automations.ts`) for each client in their own time zone. It writes `notification` rows with a unique dedupe key, then sends by Web Push, or by email where Rhys allows it. Rhys's morning list is one notification. Rules (doc 12, section 13): 2 a day at most, quiet hours, nothing for paused clients, never on rest days.

### ADR-010 · Short-on-time sessions are deterministic, not AI
- The time fit (`src/domain/training/time-fit.ts`) is a fixed set of rules with a simple time model. The same inputs always give the same version, and every change is listed with the minutes it saves.
- That makes it predictable for the client and auditable for Rhys, who sees which version was trained. It runs on the phone, so it works offline.
- Rhys controls it: which methods are on, and which exercises allow rest-pause or clusters. Warm-ups, the top set and a minimum of two working sets are never touched.
- See [12-training-and-check-ins.md](12-training-and-check-ins.md).

### ADR-011 · Images are cleaned on the phone
- Check-in images are re-encoded through a canvas before they are stored or uploaded. This strips EXIF, including GPS, fixes rotation and caps size (long edge 1600px), so no location data reaches R2 and uploads stay small on gym Wi-Fi.
- The server still validates type and size and never trusts the client's dimensions for anything security relevant.

### ADR-012 · Light and dark themes from one token set
- Colours are CSS variables only. Light is the default, dark is `data-theme="dark"`, and System follows the OS.
- The choice is resolved by an inline script before first paint (no flash) and stored on the device.

### ADR-009 · AI (optional, later)
- Off by default. When on, it drafts only. Examples: check-in summary bullets for the coach, and a first draft of a reply.
- Drafts are shown as drafts and must be edited or approved by the coach. They are never sent to a client automatically.
- Use the Claude API with zero-retention settings, and only pseudonymised payloads (no names, no photos).
- Cost is capped per month in code.

## 3. Module map (target)

```
src/
  domain/            pure logic, no I/O (built: training, nutrition, engagement)
  lib/offline/       Dexie store + sync engine (built)
  lib/feedback/      haptics/sound service + adapters (built)
  lib/motion/        motion tokens + levels (built)
  server/            (Phase 1) db client, authz, repositories, sync endpoint, media signing
  app/(client)/      client PWA routes
  app/(coach)/       coach workspace routes
  components/        UI by surface + shared primitives
```

## 4. What the prototype proves, and what it does not

| Proven in the browser with synthetic data | Not yet built (needs approval or is a later phase) |
|---|---|
| Offline-first logging that survives a hard reload, rapid taps and offline mode | Real auth, a real server, real sync endpoint |
| Idempotent outbox (no duplicates after a lost response) | Postgres schema applied anywhere |
| PR detection, volume conventions, double progression, load calculator | Programme builder UI |
| Short-on-time versions (supersets, shorter rest, rest-pause, clusters, fewer sets) | Coach controls for time-fit defaults |
| Exercise cues, demo/guide links, client notes | Own demo video library |
| Completion choreography, weight comparison, share card with privacy defaults | Coach check-in review, real photo upload to R2 |
| Check-in form with drafts, required answers and photos cleaned on the phone | Form editor |
| Light and dark themes | |
| Coach triage table, keyboard flow, macro edit with live diff | Messaging, notifications, cron |
| Reduced motion, haptic adapters, calm-motion policy | Native shell |
