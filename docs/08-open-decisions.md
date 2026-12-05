# 08 · Unresolved decisions

These need Rhys's input. A recommendation is given for each.

| ID | Decision | Options | Recommendation |
|---|---|---|---|
| **D-1** | Vercel plan | **Decided 2026-12-05:** the team is on Pro. Nothing extra to pay for hosting. | Done. No new project or deploy until Rhys approves phase 1. |
| **D-2** | Database host | **Decided 2026-12-05:** Rhys is happy with either, so it's **Neon** (cheaper, 7-day restore window). Nothing is provisioned and nothing is charged yet. | Phase 1 dev runs on local Postgres. A Neon project (free tier first) is only created after Rhys says go, and moving to the paid Launch plan needs a second yes. |
| **D-3** | App domain | `app.rdhcoaching.com` vs a separate brand | `app.rdhcoaching.com` |
| **D-4** | iOS haptics | PWA only (iOS 18+ single tick) vs a Capacitor shell in the App Store ($99/year, review process) | PWA first. Decide after the phase 8 device test. |
| **D-5** | Website Design Director skill | It was not found. Where is it? | Share the location so the direction can be checked against it |
| **D-6** | Media region | R2 EU (`weur`) vs specifying the UK only | EU is acceptable under UK adequacy. Confirm. |
| **D-7** | Retention after a client leaves | 12 months (matches Kahunas) vs 6 or 24 | 12 months, with immediate deletion on request |
| **D-8** | Exercise demo media | Film your own (best, fully owned) vs free-exercise-db images (Unlicense, provenance not fully documented) vs none at launch. The app now takes a link per exercise (your own YouTube/Vimeo upload, or an rdhcoaching.com guide) as well as uploaded files. | Own videos for your top 60 exercises, as unlisted YouTube links to start (free hosting, loaded only on tap via youtube-nocookie). Text cues everywhere. |
| **D-9** | Nutrition logging depth | Daily macro totals only vs food search. Meal plans now use 60 CoFID foods plus label foods Rhys enters, so a food list exists. | Clients still log totals. Rhys builds plans from the food list. Food search for clients later, only if they ask. |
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
| **D-19** | Tiers | **Decided 2026-12-05:** six tiers. Rhys named The Foundation, The Standard and The Performer. The other three are suggestions: The Athlete (gym alongside a sport or event), The Prep (shoot or show prep) and The Inner Circle (closest coaching, with calls). Every name and blurb is editable in `/coach/setup`. | Rename the last three if they're not right, and send the questions and habits for each tier. |

| **D-22** | Weight aim on the roadmap | Show every client their weight trend and whether it's on track, or hide it by default? Rhys can untick it per client either way, and a hidden aim never leaves the database for that client. | Shown by default, hidden for anyone with a history of disordered eating or who's asked not to see the scale. |
| **D-23** | Meal plans: what goes in the food list | CoFID 2021 only (60 foods picked so far, re-extractable from the government file) plus label foods Rhys types from a packet, checked so the calories add up. No USDA, no MyFitnessPal. Recipes (a dish built from sourced foods) later? | Send the 20–30 foods your clients eat most that aren't in the list, and any branded staples (whey, protein yoghurt, bars) with a photo of the label. Recipes after launch. |
| **D-24** | How "on track" is judged | The last two full weeks. Sessions: 90%+ of planned. Food: days on numbers vs the aim. Steps: 95%+ of the aim. Weight: within the planned % range a week, over three weeks of weigh-ins. Nothing is judged in the first two weeks of a phase, extra sessions never count, and dropping weight faster than planned shows as off track. | Use these to start and adjust after a month of real use. |