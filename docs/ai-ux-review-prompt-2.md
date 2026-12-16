# Round 2 prompt for Gemini, Grok and ChatGPT: feel, delight and simplicity

Paste everything below the line. Fresh chat each time. Attach screenshots if you can.

---

You're a senior product designer. Last round you gave me a plan for RDH Coaching, a mobile-first PWA for a UK strength coach. I'm building: a Today screen that opens on the client's own data, one-tap set logging pre-filled from the last time they did that exercise, a draggable lift chart, "same weight, different day", block vs block, a PB trail, and a "what changed in 28 days" card.

This round is about **feel and simplicity**. I want it to feel like a well-thought-out, premium app, and also dead simple: **any task is 2–3 taps from Today, maximum.**

## What I'm asking for

### 1. Button and touch feel
- Press states, hit areas, haptic moments (opt-in), disabled and loading states, destructive-action confirms.
- A small set of button types (primary, secondary, quiet, destructive). Give sizes, radii (3–12px), states and timings.
- What should feel physical, and what should stay still?

### 2. Animation
- A motion list: what animates, why, duration (ms), easing, trigger.
- Rules: nothing moves on its own, nothing blocks input, honour reduced-motion, and everything works in light and dark.
- Give me 10 specific animations and 5 I should deliberately *not* add.

### 3. Celebrations that don't feel cheap
- Moments worth marking: first session, a PB, finishing a block, finishing a week of planned sessions, a goal reached, a check-in sent.
- For each: what the client sees, how long it lasts, how it's dismissed, and the plain British line of copy.
- Hard limits: no confetti, no points, no streak or loss messaging, no reward for extra volume or extra sessions, never about bodyweight, photos or food. Nothing blocks input. Rest days never break anything. No random rewards.

### 4. Cool insights worth adding
Give me 12 insights a client would find genuinely interesting about their own training. For each: the sentence they'd read, the data it needs, the minimum data before it appears, and how it avoids overclaiming ("at this rate", never a promise).

Include a **sleep, energy and mood vs training** idea, done carefully:
- Client's own data only, never compared with anyone else.
- Show the sample size and the dates behind it ("6 of your last 12 weeks").
- Describe, don't explain. No "because". Nothing appears under 6 data points.
- Tap-through to the exact weeks so they can check it themselves.
- Opt-in, and easy to switch off.
- Show me how you'd word it so it can't be read as medical advice.

### 5. Navigation: 2–3 taps maximum
- Here are my tabs: Today, Train, Progress, Roadmap, More. More holds: check-in, book a session, From Rhys, goals, team wins, library, reminders, payments, account.
- Map every task a client does (log a set, tick a habit, log food, scan a barcode, send a check-in, book or move a session, see last month's progress, read a PDF from Rhys, give notice) and count taps from Today.
- Anything over 3 taps: tell me how to cut it. Say what should be promoted, merged or removed.
- Do the same for Rhys's tasks (review check-ins, edit a programme, see who needs attention, reply on WhatsApp, view a client's page).
- Suggest shortcuts: long-press, a "jump to" search, recent items, pinned lifts.

### 6. Layout audit checklist
Some of my boxes sit outside the page on phones. Give me a checklist I can run on every screen at 360, 390 and 430px wide, in light and dark, with large text on:
- horizontal overflow and the usual causes (long words, tables, fixed widths, `100vw`, flex children without `min-width: 0`, images, pre/code, chart SVGs);
- consistent gutters and card padding, one spacing scale;
- safe areas and the bottom nav covering content;
- keyboard covering inputs;
- tap targets under 44px;
- text truncation versus wrapping rules;
- a snippet or Playwright check that fails the build if anything scrolls sideways.

### 7. Coach "View as client"
Rhys taps a client's name, then "Client view", and sees the app exactly as that client sees it.
- UX: where the button lives, how Rhys knows he's in client view (banner, colour, exit), and how to jump between clients.
- Safety: read-only by default, no logging or ticking on their behalf by accident, nothing marks messages or notifications as read, and every view is audit-logged.
- Privacy: should bodyweight, photos and food be visible in client view? Argue both sides and recommend one.

## Hard constraints (don't break these)
No gambling mechanics. No streak threats or guilt. No rewards for extra volume or extra sessions. No leaderboards or client comparisons. Bodyweight, photos and food are private and never celebrated. No calorie-burn numbers. No in-app messaging (WhatsApp links only). Nothing moves on its own. Warm neutrals, soft blue accent, hairlines, small radii, no gradients, no glass, no purple. Fonts: Bebas Neue and Supreme. Copy: plain, short, British, no hype.

## Output
Be specific: names, measurements, timings, copy lines. Finish with a table scoring every idea Impact (1–5) and Effort (S/M/L), a "do first" list of 5, and a one-paragraph summary for my developer.
