# 02 · Infrastructure cost comparison

Prepared 5 Dec 2026. Exchange rate **$1 ≈ £0.77** (4 Dec 2026 mid-market; £1 ≈ $1.29–1.30).

> **How these prices were checked.** Vendor pricing pages could not be opened directly from this build environment; the network blocked them. Figures come from search extracts of the named official pages, cross-checked between sources where possible. Package versions and licences were checked directly against npm and GitHub. **Before any paid sign-up, open each pricing page and confirm the figure.** Prices exclude UK VAT, which some vendors add.

## Where this stands (2026-12-05)

Rhys confirmed the Vercel team is on Pro (D-1) and picked option A with Neon (D-2). **Nothing has been provisioned and nothing is being charged.** The prototype runs locally with demo data. A Neon project, an R2 bucket and a Resend account are only created once Rhys approves phase 1, and anything that costs money needs a separate yes.

## Workload assumed (25–50 clients)

| Item | Estimate at 50 clients | Basis |
|---|---|---|
| Database size | 150–400 MB after year 1 | ~4 sessions/week × 25 sets plus check-ins, nutrition and messages; under 1 KB per set row |
| Active compute | 20–60 CU-hours/month | Bursty daytime use; scale-to-zero overnight |
| Media | 3–8 GB after year 1 | Weekly check-in photos, 3 per client, re-encoded to ~250 KB, plus thumbnails |
| Email | 600–1,500/month | Auth, reminders, weekly summary |
| Function invocations | < 1M/month | |

## Options

### A · Recommended: Vercel + Neon + Better Auth + R2 + Resend

| Service | Plan | Expected monthly cost | Notes |
|---|---|---|---|
| Vercel | Existing account (Pro, confirmed 2026-12-05) | **£0 extra** | ⚠ Hobby is **non-commercial only**; a paid coaching product must run on Pro ($20 ≈ £15.45). See open decision D-1. |
| Neon Postgres | Launch (usage based, no minimum) | **£2–6** | $0.106/CU-hour, $0.35/GB-month. 40 CU-h + 0.4 GB ≈ $4.40 ≈ £3.40. 7-day PITR. London region. |
| Better Auth | Library (MIT) | £0 | Runs on our DB |
| Cloudflare R2 | Free tier, then usage | **£0–0.10** | 10 GB-month free; egress free |
| Resend | Free | £0 | 3,000/month, 100/day |
| Domain | Existing rdhcoaching.com subdomain | £0 | e.g. `app.rdhcoaching.com` |
| **Total additional** | | **≈ £3–7/month** | Inside the £10 target |

### B · Supabase project inside the existing QuoteFlow Pro org

| Service | Expected monthly cost | Notes |
|---|---|---|
| Supabase extra project (Micro compute) | **~$10 ≈ £7.70** | The org's $10 compute credit is already used by its 3 active projects, so a 4th Micro project bills about $10. Includes Auth, Storage, daily backups (7 days). |
| PITR add-on | not recommended | $100/month, so this option relies on daily backups only |
| Vercel, Resend | as option A | |
| **Total additional** | **≈ £8/month** | Inside target, with a coarser restore window |

### C · Free tiers only (not recommended for real client data)
- **Neon Free:** 6-hour restore window. Compute suspends if the 100 CU-hour monthly cap is hit, which would mean the app goes down mid-month.
- **Supabase Free:** the project pauses after a week of inactivity, there are **no automatic backups**, and there is no compliance coverage.
- Fine for development and staging. Wrong for paying clients' health data.

### D · Later, optional

| Item | When | Cost |
|---|---|---|
| Apple Developer Program (for a Capacitor iOS shell with real haptics and native push) | If iOS haptics become a must-have | $99/year ≈ £6.40/month |
| Google Play developer account | Android shell | $25 one-off |
| Resend Pro | Over 100 emails/day | $20/month (unlikely below 200 clients) |
| Claude API for optional AI drafts | Phase 9 | Capped in code, e.g. £3/month |
| Exercise demo video hosting | If you film your own library | R2 storage, zero egress: pennies |

## Comparison against Kahunas

| | Kahunas | Option A |
|---|---|---|
| Monthly | £36 | ≈ £3–7 (+ £0 if Vercel Pro already paid) |
| Data ownership | Vendor; no bulk export found | Yours, in a London Postgres you can dump at any time |
| Per-client cost growth | Plan tiers | Roughly linear and small: storage and compute |

## Cost controls built in
- Neon: set a compute cap (max CU 0.5) and keep scale-to-zero on, so a runaway query cannot bill much.
- Vercel: set a spend management limit on the team.
- R2: lifecycle rule moves originals older than 12 months to Infrequent Access, and photos are deleted when a client's retention period ends.
- Email: daily cap alarm at 80/day.
- Monthly cost check: a cron job reads usage APIs and emails Rhys if the forecast passes £10.
