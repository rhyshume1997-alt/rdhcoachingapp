# 03 · Visual direction and design system

## Source of truth

**Decision (Rhys, Phase 0 review):** the app is *not* black and gold. It uses **warm neutrals with a soft blue accent**, in a **light and a dark theme**. This overrides the website palette for the app.

What is still taken from **rdhcoaching.com** (repo `rhyshume1997-alt/rdhcoaching`):
- **Type:** Bebas Neue for display, Supreme for text.
- **Calm-site policy (`brand.css`):** "Nothing moves on its own, nothing hides until you scroll, one menu, clear text", written for visitors with OCD, ADHD or anxiety. The app keeps this policy.
- **Retired:** the old blue `#5271FF` and purple `#C46BE4` (still in `legacy/` and the logo file's original colours). The new blue is deliberately softer and warmer than `#5271FF`, and there is still no purple.

> **Not found:** the "Website Design Director" skill named in the brief is not installed in this environment and is not in any repo this session can reach. **Please share its location** so the direction can be checked against it before Phase 2 polish.

## Character

**"Warm training notebook."** Oat paper and warm charcoal, a calm soft blue for the thing to do next, big condensed numbers, and paper cards for anything you read slowly. It should feel like a well-kept logbook, not a SaaS dashboard, in daylight or at a 6am gym.

### What makes it RDH and not generic
- Hairline rules and **left accent rules** instead of boxes and heavy shadows.
- Radii of 3–12px. No pill cards, no 24px "bubbly" corners.
- **Blue means "act" or "earned".** It appears on the primary action, the current tab, selected options, PRs, milestones and today's target. Blue used for decoration is a bug.
- **Warm support colours** (apricot `--warm`, sand `--sand`) are for illustrations, confetti and technique sets (rest-pause, cluster). They never carry an action.
- **Paper surfaces** for the coach's note, the completion PR card, recipes, the share receipt and weekly recaps. Reading happens on paper, in both themes.
- Big Bebas numerals with tabular figures for every number a client checks mid-set.
- No gradients, no glass, no purple, no emoji in UI chrome, no stock illustration. Illustrations are thin line drawings in `--accent-ink`.

## Themes

- **Light** is the default `:root`. **Dark** is `:root[data-theme="dark"]`.
- The client chooses **System, Light or Dark** (`ThemeToggle`, stored in `localStorage` as `rdh:theme:v1`). An inline script in `<head>` (`src/lib/theme.ts`) resolves it before first paint, so there is no flash.
- `applyTheme` also updates `<meta name="theme-color">` so the iOS and Android status bars match.
- Components never hard-code colours. They use the tokens below. The share card is the only exception: it is rendered to a PNG with its own fixed light palette, so a shared image looks the same whatever theme the sender uses.

### Colour choice (`src/lib/accents.ts`)
- Everyone picks their own accent: **Soft blue** (default), **Teal**, **Sea**, **Slate**, **Rose**. Only the accent tokens change (`--accent`, `--accent-hi`, `--accent-edge`, `--accent-ink`, `--on-accent`, `--accent-wash`, `--accent-wash-2`, `--paper-accent`). Success green, RAG, `--warm`, paper and ink never do.
- Left out on purpose: purple; gold or amber (never black and gold, and too close to RAG amber); green (reads as `--ok`); coral and orange (too close to RAG red and `--attention`). A unit test keeps every accent at least 25° of hue away from those.
- Every accent × theme passes WCAG AA, checked in `src/lib/__tests__/accents.test.ts`: 4.5:1 for text (on-accent on the fill, accent-ink on every surface and on the wash, paper-accent on paper) and 3:1 for graphics (accent-edge on the page).
- Live: stored per person in `user_pref` (RLS: your own row only, Rhys included) and put on `<html data-accent data-theme-pref>` by the root layout, so the first paint is right on every device. Demo: localStorage only (`rdh:accent:v1`).
- Share cards, story PNGs, Lifting Lab images and the logo are always RDH brand blue.

## Tokens (implemented in `src/app/globals.css`)

| Group | Light | Dark |
|---|---|---|
| Background `--bg` / `--bg-2` | oat `#F6F1E9` / `#EFE8DD` | warm charcoal `#1A1816` / `#201D1A` |
| Raised `--raise` / `-2` / `-3` | `#FFFCF7` / `#F1EADF` / `#E6DDCF` | `#252220` / `#2E2A27` / `#38332F` |
| Ink `--ink` | `#25221E` | `#F2ECE3` |
| Muted `--muted` / `--muted-2` / `--dim` | `#5D574E` / `#6F685E` / `#726A5F` | `#C6BEB2` / `#ABA397` / `#948D82` |
| Accent fill `--accent` | soft blue `#6A93D5` | `#8FB1E6` |
| Accent text and strokes `--accent-ink` | `#3A62A6` | `#A6C3EF` |
| Text on accent `--on-accent` | `#0E1B30` | `#0E1B30` |
| Warm support `--warm` / `--sand` | apricot `#E3A57E` / `#D9C7A7` | `#E8AE88` / `#CDB894` |
| Paper `--paper` / `--paper-ink` / `--paper-accent` | `#FFFDF9` / `#22201C` / `#365C9E` | `#F3EDE3` / `#1F1C18` / `#345A9B` |
| Status `--attention` (soft clay, never alarm red) / `--calm` | `#A84F2A` / `#43735A` | `#E59B74` / `#9DC4AE` |
| Success `--ok` / `--on-ok` / `--ok-edge` / `--ok-ink` (only for "that worked") | `#5E9E78` / `#0D2016` / `#477F5F` / `#3F6F55` | `#7DB892` / `#0D2016` / `#5E987A` / `#9DC4AE` |
| Scrim `--scrim`, desktop stage `--stage` | warm 38% / `#E9E1D4` | black 55% / `#121110` |

Lines are `--line`, `--line-2` and `--line-3` (ink at 7–24%). The rest is shared by both themes:

| Group | Tokens |
|---|---|
| Type | `.d-xxl 96`, `.d-xl 64`, `.d-l 44`, `.d-m 32`, `.d-s 24` (Bebas, uppercase); `.label` (11px, 0.16em tracking); body Supreme 16 / line height 1.5 |
| Radius | `--r-xs 3`, `--r-sm 5`, `--r 7`, `--r-lg 12` |
| Space | 4-point scale `--s1`…`--s9` |
| Touch | `--tap 48px`, `--tap-lg 56px`; primary workout actions use 56–64px; check-in scale buttons are 44px tall (two rows of five on a phone). On a touch screen nothing you can press is under 44px (the `pointer:coarse` block in `globals.css`; tick boxes count their whole label); with a mouse the floor is 24px (WCAG 2.5.8). Controls use `touch-action:manipulation`, so two quick taps are two taps, never a zoom. The sweep (`e2e/sweep.spec.ts`) checks both |

**Why two accent tokens:** a soft blue light enough to feel calm as a button fill is too light for small text on oat. `--accent` is for fills (with `--on-accent` text), `--accent-ink` is for text, icons and rules on the page.

**Contrast (WCAG, measured on `--bg`):**

| Pair | Light | Dark |
|---|---|---|
| Ink | 14.1:1 | 15.1:1 |
| Muted / muted-2 | 6.4 / 4.9 | 9.6 / 7.1 |
| Dim (metadata only) | 4.7 | 5.4 |
| Accent-ink | 5.4 | 9.8 |
| Attention / calm | 4.9 / 4.9 | 7.8 / 9.2 |
| On-accent on accent (button text) | 5.5 | 7.9 |
| Paper-ink on paper | 16.0 | 14.6 |

Every text pair meets WCAG AA (4.5:1) in both themes.

## Layout rules

### Client (phone)
- One column, max 430px.
- The 5-tab bar sits at the bottom (Today, Train, Food, Progress, Messages).
- The primary action for the moment is always within thumb reach.
- On the home screen, today's session and its start button must be above the fold on a 390×844 phone. An e2e test checks this.

### Client (tablet and laptop, `src/components/client/layout.css`)
- One component tree for every size: CSS only, no user-agent sniffing.
- 768–1023px: the tabs stay at the bottom, the page is one column up to 720px.
- 1024px and up: the tabs become a side nav (232px) with the extra places (Book, From Rhys, Goals, Library, Reminders, Account) under a hairline. Pages that opt in with `wide` get up to 1180px and two columns of cards (`.dash`, `.dk-grid`, `.fl-grid`); the rest stay at 760px.
- The workout and the welcome steps stay one focused column. The check-in uses `read`: 640px at most.

### Coach on a phone (820px and under)
- The rail gives way to `PhoneNav` (`src/components/ui/PhoneNav.tsx`): four places along the bottom and More, which opens a sheet with every page, the theme switch and sign out.

### Coach (desktop)
- Three columns:
  - a rail
  - a triage table
  - a context panel for the selected client
- Rows are 58px with hover actions, and the table is keyboard driven (J/K, [/], M, ⌘K).
- Numbers are right-aligned and tabular.

### Data visualisation
- Lines are drawn in ink.
- Blue is used only for the target or the latest value.
- Missing days show as hollow markers, never interpolated silently.
- The 7-day average is shown only when 4 of 7 days have data.
- Goal charts plot real logged sets (converted to the goal's reps), a dashed line for the target and a dotted line for the projection. The projection never runs faster than 1% a week. Each chart has a text label for screen readers.
- Percentages are capped at 100%. Doing more than planned never makes a bar longer.
- Comparisons use everyday things ("about a bag of cement") and round down, never up.

### Buttons and confirmations
- Buttons should look pressable. `btn-accent` has a darker bottom edge (`--accent-edge`) that moves to the top when pressed; `btn-line` does the same with a hairline. No shadows beyond that, no gradients.
- Every send, save, book, log and publish is a `SubmitButton` (`components/feedback/Submit.tsx`). Pressed: scale 0.97 and a buzz inside the tap. Busy: says so ("Saving…") and ignores more taps. Worked: the whole button turns `--ok` green with a tick and a past-tense word ("Sent", "Saved", "Booked", "Logged") for about a second, then settles. Failed: one small sideways shake, the reason in words, and everything typed stays. Less movement keeps the colour and tick and drops the shake. `--ok` means "that worked" and nothing else: never decoration, never progress, never praise for volume. Small controls (a habit tick, a set row) get the light version, `data-done` on the element (`--ok-ink`).
- Nothing gets stuck. Server actions go through `useSafeTransition()`, `safeAction()` or `SubmitButton`'s `run()`, so a throw or a 500 ends the busy state with "That didn't go" and keeps the input.
- Things that are easy to put back get Undo on their toast (food, cancelling a booking, taking a win off Team wins, Rhys's Spoke to them / Got it / Not now, a client's habits or questions). Undo goes back through the same server action and RLS, never around them. Bigger or one-way things ask first with `useConfirm()` (`components/ui/Confirm.tsx`), an in-app dialog with plain words on both buttons. Never `window.confirm`.
- Every sub-page has a back link (`BackLink`, `components/ui/BackLink.tsx`). Every sheet and modal closes three ways: the × (`CloseX`), Escape (`useDismiss`) and a tap on the backdrop.
- After something's done, a toast (`useToast()`) slides up with a short title and one line, and goes after a few seconds. It never blocks input and tapping dismisses it. Use it for things the person did (booked, logged, sent), not for marketing.

## Motion system (implemented in `src/lib/motion/tokens.ts`)

### Principles
1. **Input first.** The pressed state appears on pointer-down within one frame.
2. **Never block.** No animation delays the next action. Celebrations float over the UI with `pointer-events: none`, and the workout stays usable through them.
3. **Intensity follows significance** (levels below).
4. **Nothing moves on its own.** No idle loops, pulses or attention-seeking shimmer. This is the website's calm policy.
5. **Reduced motion** swaps movement for opacity and colour and keeps the information. Final numbers show immediately (e2e tested).

### Springs
| Token | Use | Values |
|---|---|---|
| `press` | Button compression | stiffness 1100, damping 42, mass 0.5 |
| `snap` | Sheets, row expansion, layout | 620 / 44 / 0.8 |
| `settle` | Progress bars, counters | 210 / 30 / 1 |
| `reward` | A single overshoot, then still | 420 / 15 / 0.7 |

Press scale is 0.97 everywhere (`ui.press`), using the CSS `scale` property so it never stacks with a motion `whileTap`; `Pressable` still lets very large targets move a touch less. Presses from the keyboard don't move. Less movement and reduced motion turn the scale off.

### Levels
| Level | Example | Visual | Haptic (where available) |
|---|---|---|---|
| 1 | Tap, stepper, toggle off | Press scale | Selection tick |
| 2 | Set complete, habit done | Check draws (pathLength), number settles, 1.12 pop | Light impact |
| 3 | Workout finished, check-in sent | Full-screen choreographed completion; tap anywhere skips | Success |
| 4 | Personal record, milestone | Accent card + 60 blue/apricot/sand confetti pieces, 1.8s, falls once | Success, heavier |
| 5 | Phase complete, annual recap | Takeover, 120 pieces, 3.2s | Native pattern only |

### The Candy Crush tension, and how it is resolved
The brief asks for rewarding, game-like moments. The brand asks for calm.

The resolution:
- Rewards are **earned and rare**. Only levels 2–5 animate, and levels 4–5 happen a few times a month.
- Every celebration **falls once and stops**.
- Celebrations never block input and never loop.
- They never fire for volume alone, so excessive training is never rewarded.
- They respect reduced motion.

The result reads as premium and satisfying rather than casino-like.

## Feedback (haptics and sound)
- Components call `feedback.emit(kind)` and never touch platform APIs directly. See [06-platform-feedback.md](06-platform-feedback.md).
- Sound is **off by default**, and only levels ≥ 2 make sound.
- Haptics and sound can be turned off in settings and are mirrored in local storage.

## Engagement rules (from the brief, enforced in `src/domain/engagement`)
- Prescribed rest days count as on plan and never break a streak.
- Unscheduled days are neutral.
- Today's pending session is not a miss until the day ends.
- No rewards for extra sessions, extra volume beyond the prescription, or low bodyweight. No loot boxes, random rewards or countdown pressure.
- The streak is called "on plan", not "streak". The word frames consistency with the plan rather than daily grinding.

## Copy voice
Write it the way Rhys talks to clients in email: plain, short, British, a bit dry. If it sounds like an app or a marketing page, rewrite it.

- Contractions always. Short sentences. UK spelling.
- Say the thing once. No "not X, but Y" lines, no lists of three for rhythm, no em dashes doing the work of a full stop.
- No hype words (amazing, crush, unlock, journey, seamless), no "let's", no "you've got this", no exclamation marks, no emoji in chrome, no guilt.
- App chrome talks about Rhys by name ("Send to Rhys", "Rhys can see it"). Questions and habits Rhys writes are in Rhys's own first person ("Anything you want me to look at?").
- Never refer to Rhys with gendered pronouns in copy; use the name.
- Examples:
  - "Busy week. It happens. Don't try to make the missed ones up, just get today done." (rather than "You're behind!")
  - "It's a guide. If it moves quicker than you expect, put more on."
  - "Your weight, photos and food never go on these."
- Check-in questions and habits are Rhys's to write, per tier, in `/coach/setup`. The starter ones in `src/prototype/coach-setup.ts` are placeholders.

## Component inventory (prototype)
- **Buttons:** `btn-accent`, `btn-line`, `btn-ghost`, sizes `lg` and `block`
- **Feedback:** `ToastProvider` / `useToast()` (done-it confirmations, Undo, `tone: "problem"`), `SubmitButton` / `useSubmitState` / `useActionPhase` / `useDoneFlash`, `useSafeTransition` / `safeAction`
- **Navigation:** `BackLink`, `useConfirm()`, `CloseX` and `useDismiss()`
- **Charts:** `GoalChart` (real sets, target, projection)
- **Chips:** accent, solid, attention, calm
- **Theme:** `ThemeToggle` (compact icon button or System/Light/Dark segmented control)
- **Primitives:** `Pressable`, `AnimatedNumber`, `ProgressBar`, `DrawnCheck`, `Ring`
- **Overlays:** `Celebration`
- **Sheets:** bottom sheet (keypad, demo and cues, calculator, note, session version, share)
- **Client:** set row (incl. rest-pause and cluster rows with a hint line), aim line, exercise tools row, rest timer dock, toast with undo, time-fit panel and change list, demo player, check-in question types (number, 1–10 scale, choice, text), photo slots
- **Coach:** facts strip, triage table row, sparkline, stepper, diff box, command palette
