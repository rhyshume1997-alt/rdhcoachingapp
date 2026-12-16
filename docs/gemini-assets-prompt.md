# Prompt for Gemini: images, animations and extras for RDH Coaching

Paste everything below the line. Fresh chat. Ask it to answer in the exact format at the end.

---

You're a creative director and motion designer helping me finish a mobile-first coaching app (RDH Coaching, UK strength coach). I need a **list of assets and animation ideas I can legally use**, plus the prompts to make the ones that don't exist yet.

## The look
Warm neutrals with one soft blue accent, light and dark themes. Bebas Neue headings, Supreme body text. Hairlines (1px) and small radii (3–12px). No gradients, no glass, no purple, no black-and-gold, no big rounded cards, no stock-photo gym clichés, no cartoon mascots.
Voice: plain, short, British, no hype.

## What the app already has
Workout logging, rest timer, PBs, progress charts, weekly check-in, roadmap, food targets and barcode scan, booking, library, a first-login walkthrough, a share-card story PNG, and push reminders. The code uses an SVG illustration set and tokenised motion.

## What I need

### A. Illustrations and empty states (SVG only)
For each of these, give me a one-line concept, a visual description (shapes, line weight, colours as light/dark token names: `--bg`, `--raise`, `--ink`, `--muted`, `--accent`, `--warm`, `--paper`), and a ready-to-use image-generation prompt:
1. Empty states: no sessions logged, no PBs yet, no check-ins yet, no food logged, no bookings, no files from Rhys, offline, error.
2. Onboarding and walkthrough: 5 small spot illustrations.
3. Rest day.
4. Block complete and week complete cards (quiet, no confetti).
5. Group coaching: a welcome panel, a "your group" header, a shared-week summary.
6. 6 exercise-category icons (squat, hinge, push, pull, carry, core) as 24px line icons.

Rules: single-colour line art on transparent backgrounds so I can recolour them with CSS. Max 3 stroke widths. Nothing that looks like a person's body or a before/after. No faces.

### B. Motion (Lottie/CSS/SVG, small files)
Give me 10 micro-animations. For each: what it shows, duration (ms, 70–220), easing, trigger, and whether it's pure CSS, an SVG `<animate>`, or a Lottie file.
Must include: a set-complete tick, a habit tick, a PB tag, a bottom sheet opening, a toast, a tab underline slide, a skeleton-to-content swap (static, no shimmer), a rest-timer ring, a check-in-sent receipt, and a gentle "saved on this phone" cue.
Rules: nothing loops, nothing plays on its own, nothing blocks input, each has a `prefers-reduced-motion` fallback (instant or 80ms opacity), under 10 KB each.

### C. Sound and haptics (optional, off by default)
Suggest 4 very short UI sounds (under 150 ms, no music, no cheering) and the matching moments. Tell me where to find **royalty-free or CC0** ones, or give me synthesis settings I can generate myself with the Web Audio API.

### D. Photography and brand imagery
Don't invent photos of real people. Give me: a shot list for **Rhys's own** photos (10 shots, with framing and lighting notes) to use for the login, welcome and "from Rhys" screens, and the crop rules for 1:1, 4:5 and 9:16.

### E. Free, safely licensed sources
List the best places for icons, spot illustrations, Lottie files, sound effects and fonts, **with the licence for each** (CC0, MIT, SIL OFL, etc.) and what attribution is needed. Say clearly which ones **forbid** storing or redistributing files, and exclude those. Do not suggest scraping any proprietary exercise library or media.

### F. Group coaching look
Rhys is adding a group coaching section, separate from 1:1. Give me 5 ideas for what makes it feel like a shared programme without a leaderboard or comparison:
- a "this week with the group" strip using only group-level totals (e.g. "9 of 12 people finished their sessions") with no names, no rankings, no per-person data,
- a weekly focus card from Rhys,
- a shared session timetable,
- a group files and videos area,
- a welcome and rules card.

## Hard rules (don't break these)
No gambling mechanics, no streaks that punish, no confetti, no points, no leaderboards, no comparing people. Nothing about bodyweight, photos or food is celebrated or shared. No gradients, glass or purple. Every asset must work in light and dark. No real people's likeness.

## Output format
Use this table for A, B and C, one row per asset:

| # | Name | Where it appears | Description | Size or duration | Format | Light/dark note | Generation prompt or source link | Licence |

Finish with a checklist of what I should create first (top 8) and a short note for my developer on how to load each file type (inline SVG, Lottie, or CSS) without slowing the app.
