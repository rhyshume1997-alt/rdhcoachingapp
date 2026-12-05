# Architecture research: coaching PWA (as of 2026-12-05)

## How this was checked (read first)
- **Direct page fetches were blocked** in this session (neon.com, supabase.com, vercel.com, developers.cloudflare.com, resend.com, gov.uk, openfoodfacts.org, fdc.nal.usda.gov, help.kahunas.io and others did not resolve). For those, figures come from web-search extracts of the named official URL. I could not open the live page to check the date. Each one is tagged **[search-extract]**.
- **Checked directly [verified]:** npm registry metadata and tarballs (versions and licences), raw GitHub README and LICENSE files (Auth.js, free-exercise-db, wrkout/exercises.json, wger, ExerciseDB), and a local esbuild bundle measurement of Motion.
- **UNVERIFIED** means no source confirmed it, or the sources disagree with no clear winner.

---

## 1. Neon Postgres
- **Free plan** [search-extract, https://neon.com/docs/introduction/plans, https://neon.com/faqs/free-plan-limits-and-quotas]
  - $0. Up to 100 projects and 10 branches per project.
  - **100 CU-hours compute per project per month.**
  - **0.5 GB storage per project.** Newer pages instead say 1 GB per project (20 GB total). The sources conflict, so treat it as 0.5 to 1 GB. **UNVERIFIED which is current.**
  - **5 GB public network transfer (egress) per project per month.**
  - Overages are not billed. Hitting any limit suspends that project's compute until the next month.
- **Restore window (PITR / "history window")** [search-extract, https://neon.com/docs/introduction/plans]
  - Free: **6 hours**, capped at 1 GB-month of changes.
  - Launch: up to **7 days**. A legacy page says 14 days; 7 is the current figure.
  - Scale: up to **30 days**.
  - New projects now default to 6 hours on Free and 1 day on paid plans, so the window must be raised by hand.
- **Scale to zero (cold start)** [search-extract, https://neon.tech/docs/guides/scale-to-zero-guide]
  - Free: suspends after **5 minutes** idle and cannot be disabled.
  - Launch: configurable from 5 minutes to 7 days, or off.
  - No current official cold-start latency figure was found. **UNVERIFIED** (commonly quoted as a few hundred ms).
- **Cheapest paid plan: Launch** [search-extract, https://neon.com/pricing, https://neon.com/blog/new-usage-based-pricing]
  - Usage-based with **no monthly minimum**. The old $5 minimum was removed.
  - **$0.106 per CU-hour compute; $0.35 per GB-month storage.**
  - Neon quotes "typical spend ~$15/month".
  - One search snippet showed "From $19/month". That conflicts with the rest, so treat it as **UNVERIFIED** or stale.
  - Neon notes "pricing has changed since this post" on the Aug 2025 blog.
- **Regions** [search-extract, https://neon.com/docs/introduction/regions, https://neon.com/docs/changelog/2025-02-14]
  - **AWS Europe (London) `aws-eu-west-2`, GA since Feb 2025.** Frankfurt is `aws-eu-central-1`.
  - The product-availability table shows London supporting fewer Neon products than Frankfurt; core Postgres is supported in both.
  - A project's region is fixed at creation.
- **Compliance** [search-extract, https://neon.com/docs/introduction/plans]
  - The plans table shows "Compliance and security: Not available" on Free.
  - SOC 2, ISO 27001 and GDPR are listed under Scale.
  - The SOC 2 report is available to paid users through the Neon Trust Center.
  - Neon is owned by Databricks (https://neon.com/faqs/neon-pricing-since-databricks-acquisition). The neon.com/dpa result looked like a Databricks DPA.
  - **Neon-specific DPA on Free or Launch: UNVERIFIED.**
- **Vercel integration:** Neon is the Postgres native integration on the Vercel Marketplace, and can be billed through Vercel (see section 6).

## 2. Supabase
- **Free plan** [search-extract, https://supabase.com/pricing, https://supabase.com/kb/faqs/platform/free-plan-backups]
  - **500 MB database, 50,000 MAU, 1 GB file storage.**
  - Egress: 5 GB (plus 5 GB cached) per the pricing page, but one third-party guide says 2 GB per day. Treat it as **5 GB/month, UNVERIFIED**.
  - **Free projects are paused after 1 week of inactivity.** Limit of 2 active projects.
  - **No automatic backups on Free.** Supabase recommends regular `supabase db dump` to off-site storage. Backups cannot be downloaded on Free (https://supabase.com/docs/guides/deployment/going-into-prod). A KB note warns Free backups may be removed entirely.
- **Pro plan, $25/month** [search-extract, https://supabase.com/docs/guides/platform/billing-on-supabase, https://supabase.com/kb/faqs/platform/database-only-cost, https://supabase.com/docs/guides/platform/backups]
  - Includes **$10/month compute credit**, which covers one Micro instance (1 GB RAM).
  - 8 GB disk per project, then $0.125/GB.
  - 100,000 MAU, then $0.00325 each.
  - 250 GB egress, then $0.09/GB.
  - 100 GB file storage, then $0.0213/GB.
  - **Daily backups, last 7 days.** Team plan: 14 days.
  - The spend cap is on by default.
- **PITR add-on** [search-extract, https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery]
  - **$100/month per 7 days of retention**, per project ($200 for 14 days). Billed hourly.
  - Not covered by the spend cap, and the compute credit does not apply.
  - In practice Pro + PITR is about $125/month.
- **Compute add-ons:** Micro is covered by the credit. The price of larger sizes (Small and up) is **UNVERIFIED** (no current extract).
- **Region:** **West Europe (London) `eu-west-2` is available** [search-extract, https://supabase.com/docs/guides/platform/regions]. Database, Auth and Storage stay in the chosen region.
- **DPA:** Supabase provides a GDPR DPA at https://supabase.com/legal/dpa [search-extract, https://supabase.com/docs/guides/security/gdpr-compliance]. SOC 2 status was not confirmed in search (**UNVERIFIED**).

## 3. Auth options
- **Auth.js / NextAuth v5** [verified: https://raw.githubusercontent.com/nextauthjs/next-auth/main/README.md, npm registry]
  - The README now says: *"Auth js is now part of Better Auth. We recommend new projects to start with Better Auth unless there are some very specific feature gaps (most notably stateless session management without a database)."*
  - The handover was announced Sep 2025 (https://better-auth.com/blog/authjs-joins-better-auth, https://github.com/nextauthjs/next-auth/discussions/13252). It promises security patches and urgent fixes only.
  - npm `next-auth` latest is still **4.24.15** (2026-07-20). **v5 is still beta (5.0.0-beta.32, 2026-07-20)** and never reached stable. Release cadence has slowed to about one every 3 to 6 months.
  - **Verdict: no longer recommended for a new project.**
- **Better Auth** [verified: npm]
  - `better-auth` **1.7.29**, MIT, last published 2026-11-28. Actively released; a 1.8 beta exists.
  - **Vercel acquired Better Auth (announced 7 Jul 2026)**. It stays open source and framework-agnostic (https://vercel.com/blog/vercel-acquires-better-auth, https://better-auth.com/blog/better-auth-joins-vercel) [search-extract].
  - **TOTP/2FA:** the `better-auth/plugins/two-factor` export exists [verified in tarball]. It supports TOTP, email/SMS OTP, backup codes and trusted devices (https://better-auth.com/docs/plugins/2fa) [search-extract].
  - **Passkeys:** `@better-auth/passkey` 1.7.29, MIT [verified npm].
  - **Drizzle:** `better-auth/adapters/drizzle` export plus `@better-auth/drizzle-adapter` 1.7.29 [verified npm].
  - Library is free; you host it on your own DB.
- **Supabase Auth** [search-extract, https://supabase.com/pricing, https://supabase.com/docs/guides/platform/manage-your-usage/advanced-mfa-phone]
  - **TOTP MFA ("Basic MFA") is included on Free.** It is not confirmed to be on by default; it has to be enabled per app.
  - Phone/SMS MFA is a paid add-on: **$75/month for the first project**, then $10/month per extra project, plus SMS costs.
- **Clerk** [search-extract, https://clerk.com/changelog/2026-02-05-new-plans-more-value, https://clerk.com/pricing]
  - **Free (Hobby) plan: 50,000 Monthly Retained Users per app**, raised from 10k on 2026-02-05.
  - **MFA requires Pro**: $25/month, or $20/month billed annually.
  - Business plan is $300/month.
  - A "retained" user is one who returns 24+ hours after sign-up.

## 4. Object storage
- **Cloudflare R2** [search-extract, https://developers.cloudflare.com/r2/pricing/ (page dated 2026-10-01 per extract), https://www.cloudflare.com/en-gb/developer-platform/products/r2/]
  - **Free each month: 10 GB-month Standard storage, 1M Class A ops, 10M Class B ops.**
  - After that: **$0.015/GB-month**, Class A $4.50/M, Class B $0.36/M.
  - **Egress is free (zero).**
  - Infrequent Access: $0.01/GB-month with no free tier (third-party rate card).
- **R2 presigned URLs** [search-extract, https://developers.cloudflare.com/r2/api/s3/presigned-urls/]
  - Supported for **GET, HEAD, PUT and DELETE**. Expiry from 1 second to 7 days.
  - Generated locally with SigV4; no call to R2 is needed.
  - Work only on the S3 API domain, not on custom domains.
  - Browser uploads need bucket CORS rules. You can lock Content-Type into the signature.
- **Vercel Blob** [search-extract, https://vercel.com/docs/vercel-blob/usage-and-pricing]
  - Storage from **$0.023/GB-month**.
  - Simple ops $0.40/M; advanced ops (uploads, lists) $5/M.
  - Data transfer from **$0.05/GB**.
  - Docs examples show Pro including 5 GB storage, 100K simple ops, 10K advanced ops and 100 GB transfer. Current Pro allowances are **UNVERIFIED**; Hobby shows 1 GB / 10K.
  - Blob usage draws down the Pro $20 credit first.

## 5. Resend
- [search-extract, https://resend.com/docs/knowledge-base/account-quotas-and-limits, https://resend.com/changelog/three-domains-on-the-free-tier, https://resend.com/pricing]
  - **Free: 3,000 emails/month, 100/day** (UTC day; recipients counted separately).
  - **3 domains** on Free. It used to be 1, raised per the changelog.
  - Over the limit, the API returns 429 `daily_quota_exceeded`.
  - **Pro: $20/month for 50,000 emails**, no daily cap, about $0.90 per extra 1,000 (third-party sources; **UNVERIFIED** on the official page).

## 6. Vercel Pro
- [search-extract, https://vercel.com/docs/plans/pro-plan, https://vercel.com/docs/pricing, https://vercel.com/docs/functions/usage-and-pricing]
  - **$20/month platform fee including a $20/month usage credit.**
  - Includes **1 TB Fast Data Transfer and 10M Edge Requests.**
  - **No separately included Active CPU, memory or invocations.** These are billed on demand against the credit:
    - invocations $0.60/M
    - Active CPU from $0.128/hour
    - provisioned memory from $0.0106/GB-hour
  - For comparison, Hobby includes 4 CPU-hours, 360 GB-hours and 1M invocations.
  - At 25 to 50 users this should stay well inside the credit (my inference, not measured).
- **Cron** [search-extract, https://vercel.com/changelog/cron-jobs-now-support-100-per-project-on-every-plan, https://vercel.com/docs/cron-jobs/usage-and-pricing]
  - **100 cron jobs per project on every plan.**
  - **Pro: minimum interval once per minute, per-minute precision.** Hobby: once per day, ±59 minutes.
  - Docs say Cron Jobs are now "legacy" and moving to **Schedules (beta)**; limits may change.
- **Vercel Postgres** [search-extract, https://vercel.com/docs/postgres, https://neon.com/docs/guides/vercel-postgres-transition-guide]
  - **Discontinued.** Existing DBs were moved to Neon (Dec 2024 to Q1 2025).
  - New Postgres comes from Marketplace integrations: Neon, Supabase, Prisma Postgres and Aurora. Neon can be billed through Vercel.

## 7. Haptics and Web Push
- **`navigator.vibrate`** [search-extract, https://caniuse.com/vibration, https://developer.mozilla.org/en-US/docs/Web/API/Vibration_API, https://w3c.github.io/vibration/reports/implementation.html]
  - **Chrome on Android: supported.** Blink is the only engine that implements it. It needs a user gesture (sticky activation).
  - **Safari on iOS: not supported** (caniuse marks iOS 3.2 to 26.5 as unsupported). One MDN compat issue claims it now works; **UNVERIFIED, assume no.**
  - **Firefox: removed in v129 (Aug 2024).** On Android it had been a no-op since v79.
  - `"vibrate" in navigator` is not a reliable check.
- **iOS `<input type="checkbox" switch>` haptic trick** [search-extract, https://webkit.org/blog/15865/webkit-features-in-safari-18-0/, https://github.com/ionic-team/ionic-framework/issues/29942, community PRs]
  - The **Safari 18.0 notes officially say iOS 18 adds haptic feedback when a switch control is toggled.** The `switch` attribute appeared in Safari 17.4.
  - The trick (toggling a hidden switch through `label.click()`) works only **synchronously inside a real user gesture**. Nothing fires after an `await`, from a timer or from scroll.
  - It gives one light tick only. There are no intensity levels, and patterns are hacks.
  - On iOS 17 and earlier it silently does nothing.
  - **Standalone home-screen PWA behaviour: UNVERIFIED** (no source either way; test on device).
  - There are conflicting unverified reports that programmatic triggering is blocked on iOS 26.5+. **Treat it as fragile.**
  - Accessibility and focus side-effects come from the hidden control.
- **Web Push on iOS** [search-extract, https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/, https://heise.de/-10749652, https://documentation.onesignal.com/docs/web-push-for-ios]
  - **iOS/iPadOS 16.4+, Home Screen web apps only** (not Safari tabs).
  - Permission must be requested from a user tap inside the installed app.
  - On iOS 26 the "Open as Web App" toggle in Add to Home Screen is **on by default**, so any site added opens standalone.
- **Capacitor Haptics** (`@capacitor/haptics` 9.0.0, MIT, published 2026-11-30) [verified: npm tarball README]
  - `impact({style})` with ImpactStyle **Light / Medium / Heavy** (UIImpactFeedbackGenerator).
  - `notification({type})` with NotificationType **Success / Warning / Error** (UINotificationFeedbackGenerator).
  - `selectionStart()`, `selectionChanged()` and `selectionEnd()`.
  - `vibrate({duration})`, default 300 ms.
  - Works on iOS and Android. It resolves as a no-op on devices with no haptics hardware. Android needs the VIBRATE permission (older docs).

## 8. Kahunas data export
- **No official bulk or self-serve coach export (CSV/API) found** in the help centre [search-extract].
  - The official help articles found cover **importing** clients via CSV (First Name, Email and Payment Status are required): https://help.kahunas.io/en/articles/228-..., https://help.kahunas.io/en/articles/230-...
- Kahunas Trust page [search-extract, https://kahunas.io/trust]:
  - Archived clients' data is deleted **12 months after archiving**.
  - A coach can request an export before then, **but it is sent only to the client.**
  - There is a help guide on answering a client's data-access (GDPR) request, with a download link and a one-month deadline.
- Third-party migration sites describe a per-client **zip** (profile, check-ins, form answers, workout and nutrition logs, measurements, photos) with a 72-hour link, and say chat messages are not included (https://assistantcoach.fit/blog/kahunas-data-export-fitness-coaching/, https://coachway.io/articles/how-to-switch-from-kahunas/). **UNVERIFIED against official docs.**
- **API:** there is a **Zapier integration** (triggers such as "Checkin Forms", actions such as "Create New Client"): https://zapier.com/apps/kahunas/integrations. No public REST API docs were found (**UNVERIFIED**). An unofficial Python client exists: https://github.com/api-py/kahunas-python-client.
- **Practical implication:** plan for manual or per-client migration (Zapier for new check-ins, client-requested zips, or re-entry). Ask Kahunas support directly what a coach-level export covers.

## 9. Exercise datasets
- **yuhonas/free-exercise-db** [verified: https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/LICENSE.md, README]
  - **Unlicense (public domain dedication)**, covering JSON and images.
  - 800+ exercises. **Commercial use allowed; no attribution or share-alike required.**
  - **Caveat:** it is a restructure of wrkout/exercises.json (also Unlicense). That upstream now points commercial users to its paid wrkout.xyz dataset.
  - The original provenance of the images is not documented. **UNVERIFIED that the images were truly public domain at source**, so do a light legal sanity check before shipping them.
- **wger** [verified: https://raw.githubusercontent.com/wger-project/wger/master/README.md]
  - Code is **AGPL-3.0-or-later**.
  - **Exercise and ingredient data is "Creative Commons (see individual entries)"**, meaning a licence is set per exercise and per image.
  - Older docs say CC-BY-SA 3.0. Third-party scrapes show entries marked CC-BY-SA 4.0 with "wger.de contributors" as author [search-extract].
  - **Commercial use is allowed under CC-BY-SA, but it requires attribution per item and share-alike.** Adapted data or images must be released under the same licence.
  - Some images come from Wikipedia with their own licences. Check each entry's `license` and `license_author` fields.
- **ExerciseDB (AscendAPI)** [verified: https://raw.githubusercontent.com/ExerciseDB/exercisedb-api/main/LICENSE is AGPL-3.0 for the code; search-extract: https://exercisedb.notion.site/ExerciseDB-API-Terms-of-Use-226983b728ca8090bf7be79564e4b356]
  - The hosted API is paid (RapidAPI). Under its Terms, AscendAPI owns all data and media, including the GIFs.
  - The licence is revocable and lasts only for the subscription, and **storing or caching the data or media is prohibited**.
  - **Not suitable for embedding in your own DB.**
- Others noted, not vetted: MuscleWiki API (proprietary terms, https://api.musclewiki.com/api-terms) and ExRx (paid licence, https://exrx.net/Notes/License).

## 10. Food composition data
- **CoFID (McCance & Widdowson's)** [search-extract, https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid, https://fnnbri.quadram.ac.uk/help/, https://fnnbri.quadram.ac.uk/data/]
  - **Latest version: CoFID 2021** (gov.uk page last updated 19 March 2021). It added pork-cut data.
  - **Excel (.xlsx), 13 worksheets: 2,887 foods plus 393 in the "old foods" file.**
  - **Licence: Open Government Licence v3.0** per the Quadram FAQ ("subject to use under the Open Government Licence"). Commercial use is allowed with attribution, e.g. "Contains public sector information licensed under the Open Government Licence v3.0".
  - An older FSA-era document required a paid Click-Use licence; that is superseded.
  - The gov.uk page's own licence wording could not be fetched (**UNVERIFIED** directly).
- **Open Food Facts** [search-extract, https://openfoodfacts.github.io/openfoodfacts-server/api/tutorials/license-be-on-the-legal-side, https://wiki.openfoodfacts.org/ODBL_License]
  - **Database: ODbL 1.0.** Individual contents: Database Contents Licence. **Product images: CC BY-SA 3.0.**
  - Commercial use is allowed. Attribution is required, and **share-alike applies**: a publicly used derived database must be offered under ODbL.
- **USDA FoodData Central** [search-extract, https://fdc.nal.usda.gov/faq, https://catalog.data.gov/dataset/fooddata-central]
  - **Public domain, CC0 1.0.** Attribution is requested as a courtesy only.

## 11. Motion (formerly Framer Motion)
- [verified: npm]
  - Package is **`motion`**, currently **15.0.1** (published 2026-12-04), **MIT**. Import from `motion/react`; the `m` component is in `motion/react-m`.
  - `framer-motion` is still published at the same version, 15.0.1.
- Official size claims [search-extract, https://motion.dev/docs/react-reduce-bundle-size, https://motion.dev/docs/react-lazy-motion]:
  - The full `motion` component is about 34 to 43 kB depending on the docs version.
  - **LazyMotion + `m` gives about 4.6 to 5 kB initial**, with features loaded sync or async.
  - domAnimation is quoted from about 15 to 30 kB by different sources (**UNVERIFIED**).
- My own esbuild measurement (minified + gzip -9, React external, motion 15.0.1, so not identical to Motion's method):

  | What was bundled | Size (gzip) |
  |---|---|
  | Full `motion.div` | **~55 kB** |
  | `LazyMotion` + `domAnimation` + `m.div`, all sync | **~36 kB** |
  | `m` + `LazyMotion` shell with features lazy-loaded | **~6.7 kB initial** |

## 12. Dexie.js and IndexedDB durability on iOS
- **Dexie** [verified: npm] is **4.4.7**, published 2026-10-23, **Apache-2.0**.
- **WebKit 7-day cap** [search-extract, https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/ (2020 ITP post), https://webkit.org/blog/14403/updates-to-storage-policy/]
  - Script-writable storage (IndexedDB, localStorage, SW registrations) is deleted after **7 days of Safari use without user interaction with the site**.
  - **Home-screen web apps are effectively exempt.** They keep their own day-of-use counter, which only advances when the app itself is used. A WebKit bug (237350) suggests the cap applies to script-set cookies in home-screen apps, not to HTML storage.
- **Safari 17+ storage policy** [search-extract, https://webkit.org/blog/14403/updates-to-storage-policy/]
  - Home-screen apps get the same quotas as the browser, and the Storage API is "fully supported".
  - **`navigator.storage.persist()` is supported, but WebKit grants it by heuristics**, such as being opened as a home-screen web app.
  - A WebKit bug from March 2024 (https://bugs.webkit.org/show_bug.cgi?id=271401) reports `persist()` always returning false in Safari 17. **Current status UNVERIFIED.**
- **Implication:** treat IndexedDB as a cache or outbox, not the system of record. Sync to the server and encourage installing to the Home Screen.

## 13. GBP/USD
- [search-extract, https://tradingeconomics.com/united-kingdom/currency, https://www.macrotrends.net/3328/usd-to-uk-pound-exchange-rate, https://wise.com/gb/currency-converter/gbp-to-usd-rate/history]
  - **£1 ≈ $1.29 to $1.30 on 4 Dec 2026** (1.2936 Trading Economics, 1.2966 Fed H.10 via Macrotrends, 1.2963 Wise). This is a 12-month low.
  - **Use $1 ≈ £0.77.**
- Quick conversions:

  | USD | GBP (approx.) |
  |---|---|
  | $5 | £3.87 |
  | $10 | £7.73 |
  | $15 | £11.60 |
  | $19 | £14.70 |
  | $20 | £15.45 |
  | $25 | £19.30 |
  | $100 | £77 |

- Note that UK VAT (20%) may be added to these USD prices for UK customers (not verified per vendor).
