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
| **D-8** | Exercise demo media | Film your own (best, fully owned) vs free-exercise-db images (Unlicense, provenance not fully documented) vs none at launch. The app now takes a link per exercise (your own YouTube/Vimeo upload, or an rdhcoaching.com guide) as well as uploaded files. | Own videos for your top 60 exercises, as unlisted YouTube links to start (free hosting, loaded only on tap via youtube-nocookie). Text cues everywhere. |
| **D-9** | Nutrition logging depth | Daily macro totals only (fast, no food DB) vs food search (CoFID + USDA, no MyFitnessPal) | Totals first. Food search in phase 3b if clients ask. |
| **D-10** | Check-in form content | Rebuild your Kahunas forms as-is vs redesign | Rebuild as-is for migration, then iterate. |
| **D-11** | Weight comparisons on completion | Keep (playful) vs make optional per client | Keep, with a setting to hide them |
| **D-12** | Logo asset | The logo file still carries the old blue/purple, recoloured by CSS filter to ink (light) or white (dark) | Export a clean single-colour SVG wordmark so it can take `currentColor` |
| **D-13** | Legacy Supabase project `qkaajbgxpftauwsdevtl` | Who owns it, and does it hold real data? | Investigate and lock down (security finding F-3) |
| **D-14** | Repo visibility | It is public | Make it private now |
| **D-15** | App palette | **Decided:** warm neutrals + soft blue, light and dark, not the website's black and gold | Done. Should the website move towards it later, or stay black and gold? |
| **D-16** | Time-fit defaults | Which shortcuts are on per programme, the shortest time offered (25 min in the prototype), and which exercises allow rest-pause or clusters | Supersets, shorter rest and fewer sets on for everyone. Rest-pause and clusters per exercise, on isolation and machine work only. |
| **D-17** | Calculator | Epley with reps in reserve, rounded down, ≤12-rep sets only. Show it to everyone, or only to clients past their first block? | Everyone. It only fills a value when tapped, and history-based suggestions take priority. |
| **D-18** | Check-in form | Rhys now writes the questions per tier in `/coach/setup`. The starter questions are placeholders. Video check-ins? | Rebuild your Kahunas forms in the builder for each tier. Photos now, video later (storage cost). |
| **D-20** | Announcements: read receipts and push | Show Rhys who has read each announcement ("9 of 12")? Send a push notification when one goes out, or only show it in the app? The table for reads exists either way. | Read counts for Rhys, no names list by default. Push only for pinned announcements, once installed PWA push is tested on iOS (phase 8). |
| **D-21** | Starter content for From Rhys | The three announcements, three PDFs, Jamie's goals and timeline are placeholders | Send 2–3 real PDFs you already give clients (travel sessions, eating out) and the goals you'd set for a couple of clients. |
| **D-19** | Tiers | What are the tiers called and what decides who's on which (training age, package, goal)? The prototype has Level 1, 2 and 3. | Send the tier names and the questions and habits for each, and they'll go in as the starting setup. |
