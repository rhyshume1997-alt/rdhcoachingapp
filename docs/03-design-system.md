# 03 · Visual direction and design system

## Source of truth

The direction is taken from **rdhcoaching.com** (repo `rhyshume1997-alt/rdhcoaching`, files `brand.css`, `rdh.css`, `home.css`, fonts in `fonts/`). It is not invented.

- **Palette:** black `#0A0A0A`, warm white `#F5F2EA`, gold `#C8A45D` (hover `#D6B571`/`#D9BA76`), paper `#ECE6D8`, muted `#BDB8AD`.
- **Type:** Bebas Neue for display, Supreme for text.
- **Calm-site policy (`brand.css`):** "Nothing moves on its own, nothing hides until you scroll, one menu, clear text", written for visitors with OCD, ADHD or anxiety. The app keeps this policy.
- **Retired:** the old blue `#5271FF` and purple `#C46BE4` (still in `legacy/` and the logo file's original colours). `brand.css` explicitly forces them out on the site, and the app does the same.

> **Not found:** the "Website Design Director" skill named in the brief is not installed in this environment and is not in any repo this session can reach. The direction below is grounded in the website code instead. **Please share its location** so the direction can be checked against it before Phase 2 polish.

## Character

**"Training receipt."** Gym-floor black, printed gold rules, big condensed numbers, and paper for anything you read slowly. It should feel like a premium logbook, not a SaaS dashboard.

### What makes it RDH and not generic
- Hairline rules (1px, 8–22% warm white) and **left gold rules** instead of boxes and drop shadows.
- Radii of 3–6px. No pill cards, no 24px "bubbly" corners. Pills are used only for the website's existing CTA shape.
- **Gold means "act" or "earned".** It appears only on the primary action, the current tab rule, PRs, milestones and today's macro target. Gold used for decoration is a bug.
- **Paper surfaces** (`#F5F2EA` on black) for the coach's note, the completion PR card, recipes, the share receipt and weekly recaps. Reading happens on paper.
- Big Bebas numerals with tabular figures for every number a client checks mid-set.
- No gradients, no glass, no purple, no emoji in UI chrome, no stock illustration. Illustrations are thin gold line drawings (completion comparisons).

## Tokens (implemented in `src/app/globals.css`)

| Group | Tokens |
|---|---|
| Surface | `--bg #0A0A0A`, `--bg-2`, `--raise`, `--raise-2`, `--raise-3` (warm greys, never blue-grey) |
| Ink | `--ink #F5F2EA`, `--muted`, `--muted-2`, `--dim`; lines `--line`, `--line-2`, `--line-3` |
| Gold | `--gold`, `--gold-hi`, `--gold-deep`, `--gold-wash`, `--on-gold` |
| Paper | `--paper`, `--paper-2`, `--paper-ink`, `--paper-muted`, `--paper-gold`, `--paper-line` |
| Status | `--attention #E0895F` (soft clay, never alarm red), `--calm #8FB3A0` |
| Type | `.d-xxl 96`, `.d-xl 64`, `.d-l 44`, `.d-m 32`, `.d-s 24` (Bebas, uppercase); `.label` (11px, 0.16em tracking); body Supreme 16 / line height 1.5 |
| Radius | `--r-xs 3`, `--r-sm 4`, `--r 6`, `--r-lg 10` |
| Space | 4-point scale `--s1`…`--s9` |
| Touch | `--tap 48px`, `--tap-lg 56px`; primary workout actions use 56–64px |

**Contrast:**
- Body text on black ≥ 12:1.
- `--muted` on black ≈ 9.9:1.
- `--dim` (≈ 4.6:1) is only for non-essential metadata.
- Gold on black ≈ 8.6:1.
- Paper-ink on paper ≥ 15:1.

## Layout rules

### Client (phone)
- One column, max 430px.
- The 5-tab bar sits at the bottom (Today, Train, Food, Progress, Messages).
- The primary action for the moment is always within thumb reach.
- On the home screen, today's session and its start button must be above the fold on a 390×844 phone. An e2e test checks this.

### Coach (desktop)
- Three columns:
  - a rail
  - a triage table
  - a context panel for the selected client
- Rows are 58px with hover actions, and the table is keyboard driven (J/K, [/], M, ⌘K).
- Numbers are right-aligned and tabular.

### Data visualisation
- Lines are drawn in ink.
- Gold is used only for the target or the latest value.
- Missing days show as hollow markers, never interpolated silently.
- The 7-day average is shown only when 4 of 7 days have data.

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

Press scale depends on control size: 0.92 small, 0.96 medium, 0.975 large. Big buttons move less so they do not feel mushy.

### Levels
| Level | Example | Visual | Haptic (where available) |
|---|---|---|---|
| 1 | Tap, stepper, toggle off | Press scale | Selection tick |
| 2 | Set complete, habit done | Check draws (pathLength), number settles, 1.12 pop | Light impact |
| 3 | Workout finished, check-in sent | Full-screen choreographed completion; tap anywhere skips | Success |
| 4 | Personal record, milestone | Gold card + 60 gold/paper confetti pieces, 1.8s, falls once | Success, heavier |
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
- Plain, warm, UK English, written as Rhys.
- Examples:
  - "Rhys has set a shorter version for weeks like this" (rather than "You're behind!").
  - "Every working rep added together, not one lift" (an honest caption on volume comparisons).
- No exclamation marks in system messages, no emoji in chrome, no guilt.

## Component inventory (prototype)
- **Buttons:** `btn-gold`, `btn-line`, `btn-ghost`, sizes `lg` and `block`
- **Chips:** gold, solid, attention, calm
- **Primitives:** `Pressable`, `AnimatedNumber`, `ProgressBar`, `DrawnCheck`, `Ring`
- **Overlays:** `Celebration`
- **Sheets:** bottom sheet (keypad, info, share)
- **Client:** set row, rest timer dock, toast with undo
- **Coach:** facts strip, triage table row, sparkline, stepper, diff box, command palette
