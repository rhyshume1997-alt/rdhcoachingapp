# 08 · Unresolved decisions

These need Rhys's input. A recommendation is given for each.

| ID | Decision | Options | Recommendation |
|---|---|---|---|
| **D-1** | **Is the Vercel team on Pro?** Hobby is non-commercial only. | Already Pro → £0 extra. Hobby → Pro adds ~£15.45/month, which breaks the £10 target. The alternative is Cloudflare Workers via OpenNext ($5/month) at the cost of some Next.js features. | Confirm the plan. If Hobby, choose between Pro (simplest, and it covers your other client sites) and Workers. |
| **D-2** | Database host | Neon Launch (≈ £3–6, 7-day PITR) vs a Supabase project in the QuoteFlow org (≈ £7.70, daily backups, all-in-one dashboard) | **Neon** for cost and restore window, unless you value one dashboard more. |
| **D-3** | App domain | `app.rdhcoaching.com` vs a separate brand | `app.rdhcoaching.com` |
| **D-4** | iOS haptics | PWA only (iOS 18+ single tick) vs a Capacitor shell in the App Store ($99/year, review process) | PWA first. Decide after the phase 8 device test. |
| **D-5** | Website Design Director skill | It was not found. Where is it? | Share the location so the direction can be checked against it |
| **D-6** | Media region | R2 EU (`weur`) vs specifying the UK only | EU is acceptable under UK adequacy. Confirm. |
| **D-7** | Retention after a client leaves | 12 months (matches Kahunas) vs 6 or 24 | 12 months, with immediate deletion on request |
| **D-8** | Exercise demo media | Film your own (best, fully owned) vs free-exercise-db images (Unlicense, provenance not fully documented) vs none at launch | Own videos for your top 60 exercises. Text cues elsewhere. |
| **D-9** | Nutrition logging depth | Daily macro totals only (fast, no food DB) vs food search (CoFID + USDA, no MyFitnessPal) | Totals first. Food search in phase 3b if clients ask. |
| **D-10** | Check-in form content | Rebuild your Kahunas forms as-is vs redesign | Rebuild as-is for migration, then iterate. |
| **D-11** | Weight comparisons on completion | Keep (playful) vs make optional per client | Keep, with a setting to hide them |
| **D-12** | Old logo asset colours | The logo file still carries the old blue/purple, recoloured by CSS filter | Export a clean white/black/gold SVG wordmark |
| **D-13** | Legacy Supabase project `qkaajbgxpftauwsdevtl` | Who owns it, and does it hold real data? | Investigate and lock down (security finding F-3) |
| **D-14** | Repo visibility | It is public | Make it private now |
