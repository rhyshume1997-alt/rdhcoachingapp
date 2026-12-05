# 05 · Security and privacy assessment

The app processes **special-category personal data under UK GDPR Article 9**: health, body measurements, progress photos, injuries and possibly medication or menstrual-cycle notes from check-ins. RDH Coaching is the **controller**. Each infrastructure vendor is a **processor**.

## A. Findings in the existing estate (action needed, not changed by this work)

| # | Finding | Risk | Recommendation |
|---|---|---|---|
| F-1 | **This repository (`rdhcoachingapp`) is public.** | Anyone can read the code and its history, including the legacy prototype. | Make the repo **private** before any real client work. (Settings → General → Danger zone → Change visibility.) |
| F-2 | `legacy/src/App.jsx:16` hard-codes a coach PIN `RDH2025`, checked in the browser. | Client-side "auth" is bypassable, and the PIN is public in git history. | Treat it as compromised. Don't reuse it anywhere. Retire the legacy app. |
| F-3 | `legacy/src/App.jsx:454-455` contains a Supabase URL (`qkaajbgxpftauwsdevtl`) and a publishable key, and reads/writes a key-value table directly from the browser. | That project is **not in your QuoteFlow org**, so it is unknown who owns it or whether RLS is on. If RLS is off, anyone can read or write whatever is stored there. | Find which account owns that project. If it holds any real client data, enable RLS or pause it and rotate keys. If it is unused, delete it. |
| F-4 | Git history retains F-2 and F-3 even if files are deleted. | | Rotation is the fix, not deletion. Optionally rewrite history once the repo is private. |

The legacy app was moved to `legacy/` unchanged and is excluded from the build.

## B. Controls designed into the new platform

### Authentication
- Better Auth (or Supabase Auth if ADR-002 flips) with email verification.
- **TOTP MFA mandatory for coach/admin.** It is enforced server-side at sign-in, not by hiding a button.
- Passkeys are offered to everyone. Clients get magic links as a fallback.
- **Every client has their own login, and nobody signs up on their own.** Rhys creates the client, then an invite. The link carries 32 random bytes; only the SHA-256 is stored (`client_invite.token_hash`). It works once, lasts at most 7 days (a table check), and making a new one revokes the old. `accept_invite` runs on the server as a security-definer function. A wrong, used or expired link all get the same answer, so a link can't be used to find out who's a client. Invite pages send `Referrer-Policy: no-referrer` so the token doesn't leak to embeds.
- Clients sign in with a passkey (Face ID / fingerprint) or a one-time email link (15 minutes, single use). The "link sent" message is the same whether or not the email has an account. No client passwords to leak or reuse.
- Rate limiting and lockout on sign-in, OTP and reset endpoints. Breached-password check (k-anonymity) on set and reset.
- Sessions in the database, revocable from the coach panel ("sign out all devices"). Cookies are HttpOnly, Secure and SameSite=Lax.

### Authorisation
- Authorisation is enforced **on the server only**. Every data function requires a session and returns client-scoped queries.
- **Postgres RLS is forced on every client-owned table** as the second line (tested: cross-tenant read, insert and update are blocked).
- Prescribed tables are writable only by the coach role. Clients only ever see published versions.
- **There is no database, storage or service-role credential in the browser.** Secrets live in Vercel environment variables for Production only, and preview deployments use a separate, synthetic database.

### Media
- Private R2 bucket. Object keys are random UUIDs with no names in them.
- Presigned PUT URLs last 5 minutes and lock the content type and maximum size. Presigned GET URLs last 10 minutes and are issued per request after an authorisation check.
- EXIF and GPS are stripped on the device before upload and again when the server re-encodes.
- Photo viewing is written to `audit_log`.
- **Photos and bodyweight are never included in shared content.** The share sheet hard-excludes them in code, not just through a default toggle.

### Transport and application
- HTTPS only with HSTS.
- Security headers are already set in `next.config.ts`:
  - nosniff
  - frame DENY
  - a strict referrer policy
  - a Permissions-Policy
- A Content-Security-Policy with nonces is added in Phase 1.
- Server actions check origin. Mutation routes require the session plus a same-site cookie.
- Input is validated with zod at every boundary, and the sync endpoint rejects unknown op kinds.
- Dependencies get Dependabot and `npm audit` in CI, and the lockfile is committed.

### On the device
- Offline data lives in a per-user IndexedDB that is destroyed on sign-out.
- The service worker never caches API responses that contain health data. It caches only the app shell and static assets.
- Notifications and emails never contain health data in their text. Rhys's reminder wording is checked for weights, kcal and macros, and placeholders come from a fixed list, so none can slip in.
- Push subscription keys are readable only by the device's owner and the sender job. Rhys can't see them.

### Payments, bookings and messaging
- Card and bank details only ever go to Stripe (Checkout, payment links and the customer portal). The app stores Stripe ids, the brand and the last four digits, never full numbers.
- Stripe's secret key and webhook signing secret live on the server only. Payment and invoice rows are written only by the verified webhook; clients can read their own and can't edit them.
- The `client_reference_id` on a payment link is the client's opaque id, nothing else: Stripe says it mustn't hold anything sensitive.
- Ending coaching goes through `give_notice()`, which changes only the caller's own subscription.
- Other clients' bookings are never sent to a client, only busy time ranges. Rhys's notes on greyed-out times stay with Rhys.
- WhatsApp is a link that opens the client's own WhatsApp. No messages pass through the app and nothing is sent to Meta by the app. Clients are told to keep weights, photos and check-in answers in the app. The WhatsApp Business Platform isn't used (Meta holds the keys there, data goes to the US, and health data is special category).
- Referral rows aren't readable by clients; referrers see counts only, so nobody learns who signed up.

### Data protection (UK GDPR)
| Requirement | How it is met |
|---|---|
| Lawful basis + Art. 9 condition | Contract (coaching) + **explicit consent** for health data and, separately, for photos. Stored in `consent` with the wording version. |
| Transparency | Plain-English privacy notice at invite, listing processors and regions. |
| Data minimisation | DOB optional. No address. Photos opt-in. |
| Data residency | Postgres in London. R2 location hint `weur` (EU), which needs confirming against your appetite (D-6). Vercel functions pinned to `lhr1`. |
| Processor agreements | Sign DPAs with Vercel, Neon (Databricks DPA, **to verify that it covers Neon on the Launch plan**) or Supabase, Cloudflare and Resend. Keep a list in the privacy notice. |
| Access / portability | Coach can export a client's full data (JSON + CSV + photos zip) in one click. Logged. |
| Erasure | Archive → `retention_until` = archive date + 12 months (configurable). Retention cron hard-deletes rows and media after that. Immediate deletion on request. |
| Breach | 72-hour ICO notification runbook in `docs/` (Phase 1). Audit log supports investigation. |
| ICO fee | Check whether RDH Coaching has paid the ICO data protection fee (tier 1, around £52/year). It is required for most businesses processing personal data. |
| DPIA | **Recommended** because the app handles special-category data at scale over time. A short DPIA template will be filled in during Phase 1. |

### Backups and recovery
- Neon PITR is 7 days. On top of that, a weekly encrypted `pg_dump` goes to a separate R2 bucket with 35-day retention, and a restore is rehearsed quarterly.
- RPO is a few minutes with PITR. RTO is under 1 hour.

## C. Residual risks
- **iOS can evict IndexedDB for a Safari tab that goes unused for 7 days.** This is mitigated by syncing at every set while online and by encouraging installation to the home screen, which is exempt in practice.
- **A lost or stolen phone exposes whatever is on it.** Mitigations: the device passcode, a 30-day session idle timeout, and the coach can revoke sessions.
- **AI drafts (if enabled) send pseudonymised text to a US processor.** They are off by default, need a DPA, and need a separate consent line.
