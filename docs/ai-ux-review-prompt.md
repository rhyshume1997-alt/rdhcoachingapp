# Prompt for Gemini, Grok and ChatGPT: UI/UX review

Paste everything below the line into each one. Attach 4–6 screenshots if you can (Today, workout, check-in, progress, roadmap, Rhys's Today). Run it in a fresh chat each time so they don't influence each other.

---

You're a senior product designer and behavioural-design lead who has shipped fitness and habit apps people open daily. I want a ruthless UI/UX review and a concrete plan to make my coaching app something clients want to open, poke around in, and come back to. They should feel curious about their own progress and want to see more of it.

## The product
RDH Coaching is a mobile-first PWA for an online strength and physique coach (Rhys, UK). Clients get programmes, log sets offline, answer a weekly check-in, tick daily habits, log food against targets, book sessions, and follow a roadmap of phases toward goals. Rhys sees a Today list, an at-risk list, check-in review and per-client pages.

Screens: Today, workout logging (rest timer, PBs, end-of-session highlights), progress (strength charts, PRs, consistency), weekly check-in (with "your week" summary from logs), roadmap (phases, week-by-week goals, on/off track), food targets and meal plans (barcode scan, search), cardio, goals, booking, library, team wins, "from Rhys" announcements and PDFs.

Look: warm neutrals, soft blue accent, light and dark themes, Bebas Neue headings, Supreme body, hairline borders, small radii, no gradients, no glass, no purple. Voice: plain, short, British, no hype.

## The goal
Make the app more engaging and more *insightful*. Specifically:
1. A client opens it and within 3 seconds sees something about *their own data* that makes them want to tap deeper.
2. They can explore and analyse their own progress: filter, compare, scrub through time, see patterns, ask "what changed?". Playing with their numbers should be enjoyable.
3. They leave each visit with a reason to come back that comes from their own progress, not from a notification.
4. Logging feels fast and a bit satisfying, so it doesn't feel like homework.

## Hard constraints (don't suggest anything that breaks these)
- No gambling mechanics: no variable rewards, loot boxes, spin wheels, or randomised prizes.
- No streak threats, guilt, loss-aversion pop-ups, or "you'll lose X" messaging. Rest days never break consistency.
- Don't reward extra volume, extra sessions, or bodyweight loss. Nothing counts beyond planned sessions.
- No leaderboards, comparisons between clients, public weights, or reactions.
- No points, XP inflation, confetti that blocks input, or sound/haptics that aren't opt-in and instant.
- Bodyweight, photos and food are private and never shareable or celebrated.
- No calorie-burn numbers. No invented nutrition values. No praise filler.
- Nothing moves on its own; animation is short and purposeful; every screen must work in light and dark.
- Honest insight only: anything the app says must come from the client's real logs and be worded so it never claims more than the data shows (e.g. "at this rate", never a promise).
- No in-app messaging. WhatsApp links only.

The aim is *compelling, not compulsive*: curiosity, ownership of data, visible progress, and small moments of delight. Not dark patterns.

## What I want back
1. **First impressions (top 5 problems)**: the biggest UX or UI weaknesses an app like this typically has, and how to tell if mine has them.
2. **The "open it and mess about" layer**: 8–10 specific features or interactions for exploring progress (e.g. scrubbable timelines, "compare this block to last block", tap a PR to replay the lifts that led to it, "what changed this month" view, pattern cards). For each: what the client sees, what they tap, what data it needs, why it pulls them in, and whether it respects my constraints.
3. **Reasons to return** (no streak threats): 5 ideas, such as "your week so far", a next-milestone view, a Sunday recap, an unfinished insight to open.
4. **Micro-interactions and logging speed**: 8 concrete ideas (gesture, default, haptic or motion cue, empty state, skeleton, etc.), each with a duration and trigger.
5. **Information hierarchy for Today**: a wireframe in text for the ideal client Today screen, top to bottom, with what's above the fold on a 390px-wide phone.
6. **Rhys's side**: 3–5 changes so he spends less time hunting and more time coaching.
7. **Ranked roadmap**: score every idea by impact (1–5) and build effort (S/M/L), then give me a "do first" list of 5.
8. **What to cut or simplify**: anything that adds noise.

Be specific. Name components, layouts, copy lines (in plain British, Rhys's voice), and rough measurements. Skip generic advice like "add gamification" or "improve onboarding". If an idea you love conflicts with a constraint above, say so and offer the closest version that doesn't.

Finish with a one-paragraph summary I can hand to my developer.
