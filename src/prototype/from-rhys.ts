import type { ClientFacts, FromRhys } from "@/domain/coaching/broadcasts";
import { strengthSinceStart, type Goal, type LiftHistory, type LiftPoint } from "@/domain/engagement/progress";
import { fmtKg } from "@/domain/training/records";
import { coachClients, TODAY } from "./fixtures";

/** Synthetic starting point for announcements, files and wins. Rhys replaces all of it. */

export const DEMO_PDFS: Record<string, { title: string; lines: string[] }> = {
  f_travel: {
    title: "Hotel gym and travel sessions",
    lines: [
      "Away for a few days? Do one of these instead of skipping. Log it in the app like normal.",
      "",
      "Session A (dumbbells and a bench)",
      "Goblet squat 3 x 10-12. DB bench 3 x 8-10. One arm row 3 x 10 each side. Lateral raise 3 x 15.",
      "",
      "Session B (nothing but a floor)",
      "Split squat 3 x 12 each side. Push-up 3 x as many as you can with 2 left. Backpack row 3 x 12.",
      "",
      "Rest days stay rest days. Get your steps in and eat roughly like you do at home.",
    ],
  },
  f_eating_out: {
    title: "Eating out without wrecking the week",
    lines: [
      "One meal out never ruined anyone. It's the whole weekend turning into one long meal that does it.",
      "",
      "Pick a protein first, then build the rest around it.",
      "Have a look at the menu before you go so you're not deciding when you're starving.",
      "Log your best guess. A rough number is better than a gap.",
      "Next morning, back to normal. No skipping meals to make up for it.",
    ],
  },
  f_peak_week: {
    title: "Peak week notes",
    lines: [
      "This is only for you if we've talked about it. Don't freelance any of this.",
      "",
      "Training drops, food and water are set day by day in your plan, and we check in every day that week.",
      "Message me if anything feels off. Better too many messages than one too few.",
    ],
  },
};

export const DEFAULT_FROM_RHYS: FromRhys = {
  announcements: [
    {
      id: "a_xmas", pinned: true, sentAt: "2026-12-04T18:30:00Z", audience: { kind: "all" }, fileId: "f_travel",
      title: "Christmas and New Year",
      body: "Gym hours are going to be all over the place for the next few weeks, so plan your sessions round them.\n\nCheck-ins still go in as normal. If you're away, there's a hotel gym session in your files. Do what you can, enjoy it, and we'll pick it straight back up in January.\n\nAny questions let me know.",
    },
    {
      id: "a_l2_questions", pinned: false, sentAt: "2026-11-30T09:10:00Z", audience: { kind: "tiers", tierIds: ["tier_2"] },
      title: "Couple of new check-in questions",
      body: "I've added a waist measurement and a question on what got in the way. Same as always, first answer that comes into your head. It helps me see the full week, not just the scale.",
    },
    {
      id: "a_eating_out", pinned: false, sentAt: "2026-11-14T12:00:00Z", audience: { kind: "all" }, fileId: "f_eating_out",
      title: "Eating out guide",
      body: "Loads of you have asked about meals out, so I've put it in one place. Have a read before the work do.",
    },
  ],
  files: [
    { id: "f_travel", title: "Hotel gym and travel sessions", note: "For when you're away", fileName: "travel-sessions.pdf", sizeBytes: 0, addedAt: "2026-12-04T18:20:00Z", audience: { kind: "all" } },
    { id: "f_eating_out", title: "Eating out without wrecking the week", fileName: "eating-out.pdf", sizeBytes: 0, addedAt: "2026-11-14T11:50:00Z", audience: { kind: "all" } },
    { id: "f_peak_week", title: "Peak week notes", note: "Only if we've talked about it", fileName: "peak-week.pdf", sizeBytes: 0, addedAt: "2026-10-02T10:00:00Z", audience: { kind: "tiers", tierIds: ["tier_5"] } },
  ],
  wins: [
    { id: "w_1", clientId: "c1", kind: "consistency", sentAt: "2026-11-21T19:05:00Z", text: "Four weeks on plan without a gap. That's the stuff nobody sees and it's why this is working." },
  ],
  handled: [],
};

/** Jamie's main lifts since joining (synthetic). */
export const LIFT_HISTORY: Record<string, LiftHistory> = {
  ex_hack_squat: { exerciseId: "ex_hack_squat", name: "Hack Squat", points: [
    { date: "2025-09-10", loadKg: 100, reps: 8 }, { date: "2025-09-17", loadKg: 105, reps: 8 }, { date: "2025-11-05", loadKg: 115, reps: 8 },
    { date: "2026-02-11", loadKg: 122.5, reps: 8 }, { date: "2026-06-03", loadKg: 130, reps: 8 }, { date: "2026-11-10", loadKg: 135, reps: 8 }, { date: "2026-12-01", loadKg: 140, reps: 8 },
  ] },
  ex_incline_smith: { exerciseId: "ex_incline_smith", name: "Incline Smith Press", points: [
    { date: "2025-09-11", loadKg: 60, reps: 7 }, { date: "2025-09-18", loadKg: 62.5, reps: 7 }, { date: "2026-01-15", loadKg: 70, reps: 7 },
    { date: "2026-06-04", loadKg: 75, reps: 7 }, { date: "2026-11-28", loadKg: 80, reps: 7 },
  ] },
  ex_ct_row: { exerciseId: "ex_ct_row", name: "Chest Supported T-Bar Row", points: [
    { date: "2025-09-12", loadKg: 25, reps: 10 }, { date: "2025-09-19", loadKg: 27.5, reps: 10 }, { date: "2026-03-01", loadKg: 35, reps: 10 }, { date: "2026-11-28", loadKg: 40, reps: 10 },
  ] },
  ex_seated_db_press: { exerciseId: "ex_seated_db_press", name: "Seated DB Shoulder Press", points: [
    { date: "2025-09-11", loadKg: 22, reps: 10 }, { date: "2026-04-01", loadKg: 26, reps: 10 }, { date: "2026-11-28", loadKg: 30, reps: 10 },
  ] },
};

/** Targets Rhys has set for Jamie. */
export const GOALS: Goal[] = [
  { id: "g_incline", label: "Incline Smith 85kg for 6", exerciseId: "ex_incline_smith", targetKg: 85, reps: 6, note: "By the end of this block" },
  { id: "g_hack", label: "Hack squat 150kg for 8", exerciseId: "ex_hack_squat", targetKg: 150, reps: 8 },
];

/** Things that happened, for the timeline. Phases and milestones only, no weights. */
export const TIMELINE: { date: string; title: string; detail?: string; kind: "start" | "phase" | "milestone" | "pr" }[] = [
  { date: "2025-09-08", title: "Started with RDH", kind: "start" },
  { date: "2025-10-20", title: "25 sessions", kind: "milestone" },
  { date: "2026-01-12", title: "Fat loss phase done", detail: "16 weeks", kind: "phase" },
  { date: "2026-03-02", title: "50 sessions", kind: "milestone" },
  { date: "2026-06-03", title: "Hack squat 130kg × 8", detail: "First time past 125", kind: "pr" },
  { date: "2026-10-26", title: "Growth block 2 started", kind: "phase" },
  { date: "2026-12-01", title: "Hack squat 140kg × 8", kind: "pr" },
];

const setText = (p: LiftPoint) => `${fmtKg(p.loadKg)} × ${p.reps}`;
const first = (id: string) => coachClients.find((c) => c.id === id)?.name.split(" ")[0] ?? id;

/** What the app knows about a few clients this week, for win suggestions (synthetic). */
export const CLIENT_FACTS: ClientFacts[] = [
  { clientId: "c1", firstName: first("c1"), newPrs: [{ exercise: "Hack Squat", detail: "140kg × 8", date: "2026-12-01" }], weeksOnPlan: 5, sessionsCompleted: 94,
    strength: Object.values(LIFT_HISTORY).map((h) => strengthSinceStart(h, TODAY)).filter((x) => x != null).map((x) => ({ exercise: x.name, then: setText(x.then), now: setText(x.now), changePct: x.changePct })) },
  { clientId: "c3", firstName: first("c3"), newPrs: [], weeksOnPlan: 12, sessionsCompleted: 151, strength: [] },
  { clientId: "c5", firstName: first("c5"), newPrs: [{ exercise: "Romanian Deadlift", detail: "110kg × 8", date: "2026-12-03" }], weeksOnPlan: 3, sessionsCompleted: 51, strength: [] },
  { clientId: "c7", firstName: first("c7"), newPrs: [], weeksOnPlan: 26, sessionsCompleted: 201, strength: [] },
];
