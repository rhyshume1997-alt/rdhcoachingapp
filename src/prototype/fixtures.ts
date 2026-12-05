/**
 * SYNTHETIC DATA ONLY. Fictional people, generated numbers. Used by the Phase 0 prototype.
 * Production routes must never import from src/prototype (enforced by a lint rule in Phase 1).
 */
import type { ExerciseRef, LoggedSet, SetPrescription } from "@/domain/training/types";
import type { DayTypeTarget } from "@/domain/nutrition/macros";
import { estimateSeconds, FIT_ORDER, type FitExercise, type FitMethod, type MovementPattern } from "@/domain/training/time-fit";

export const TODAY = "2026-12-05"; // Saturday

export const client = {
  id: "c_demo_jamie",
  firstName: "Jamie",
  lastName: "Reid",
  bodyweightKg: 82.4,
  joined: "2025-09-08",
  sessionsCompleted: 94,
  phase: { name: "Growth", block: 2, week: 6, weeks: 16, start: "2026-10-26", end: "2027-02-14" },
};

export const coach = { firstName: "Rhys", initials: "RH" };

export interface ExercisePlan {
  ref: ExerciseRef & {
    equipment: string; incrementKg: number; cues: string[]; alternatives: string[]; muscles: string;
    /** time fit metadata, set by the coach in the exercise library */
    pattern: MovementPattern; compound: boolean; techniques?: ("rest_pause" | "cluster")[];
    /** coach supplied demo: own upload or a pasted link (YouTube, Vimeo, any https page) */
    demo?: { url: string; label: string };
  };
  supersetGroup?: string;
  sets: SetPrescription[];
  /** last time's sets, same order as `sets` */
  last: { loadKg: number; reps: number; rir?: number }[];
  lastDate: string;
  note?: string;
}

const P = (type: SetPrescription["type"], repsMin: number, repsMax: number, rir?: number, restSeconds = 120, loadDropFromTop?: number): SetPrescription => ({ type, repsMin, repsMax, rir, restSeconds, loadDropFromTop });

export const workout = {
  id: "w_upper3",
  version: 4,
  title: "Upper 3",
  subtitle: "Press focus",
  estMinutes: 55,
  exercises: [
    {
      ref: {
        id: "ex_incline_smith", name: "Incline Smith Press", loading: "bilateral_total", equipment: "Smith machine", incrementKg: 2.5, pattern: "push", compound: true, techniques: ["cluster"],
        demo: { url: "https://www.rdhcoaching.com/4-form-fix-checklist.html", label: "Form fix checklist" },
        muscles: "Upper chest · front delts · triceps",
        cues: ["Bench at 30°, bar to upper chest", "Shoulder blades pinned, 2 seconds down", "Stop 1 rep shy on the top set"],
        alternatives: ["Incline DB Press", "Incline Machine Press"],
      },
      sets: [P("warmup", 8, 8, undefined, 60), P("warmup", 4, 4, undefined, 90), P("top", 6, 8, 1, 180), P("backoff", 8, 10, 2, 150, -0.1), P("backoff", 8, 10, 2, 150, -0.1)],
      last: [{ loadKg: 40, reps: 8 }, { loadKg: 60, reps: 4 }, { loadKg: 80, reps: 7, rir: 1 }, { loadKg: 72.5, reps: 9, rir: 2 }, { loadKg: 72.5, reps: 8, rir: 2 }],
      lastDate: "2026-11-28",
      note: "If 80 moves well for 8, that's the job done. Don't chase 82.5 yet.",
    },
    {
      ref: {
        id: "ex_seated_db_press", name: "Seated DB Shoulder Press", loading: "per_hand_pair", equipment: "Dumbbells", incrementKg: 2, pattern: "push", compound: true,
        demo: { url: "https://www.rdhcoaching.com/4-form-fix-checklist.html", label: "Form fix checklist" },
        muscles: "Front & side delts · triceps",
        cues: ["Bench one notch off upright", "Elbows slightly forward of the bar path", "Control the bottom, no bounce"],
        alternatives: ["Machine Shoulder Press", "Smith Seated Press"],
      },
      sets: [P("straight", 8, 10, 1, 120), P("straight", 8, 10, 1, 120), P("straight", 8, 10, 1, 120)],
      last: [{ loadKg: 30, reps: 10, rir: 1 }, { loadKg: 30, reps: 9, rir: 1 }, { loadKg: 30, reps: 8, rir: 1 }],
      lastDate: "2026-11-28",
    },
    {
      ref: {
        id: "ex_ct_row", name: "Chest Supported T-Bar Row", loading: "plate_loaded_per_side", equipment: "Plate loaded", incrementKg: 2.5, pattern: "pull", compound: true, techniques: ["rest_pause"],
        muscles: "Upper back · lats",
        cues: ["Chest stays on the pad", "Drive elbows back, pause 1s", "Full stretch at the bottom"],
        alternatives: ["Chest Supported DB Row", "Seated Cable Row"],
      },
      sets: [P("straight", 8, 10, 1, 120), P("straight", 8, 10, 1, 120), P("straight", 8, 10, 1, 120)],
      last: [{ loadKg: 40, reps: 10, rir: 1 }, { loadKg: 40, reps: 9, rir: 1 }, { loadKg: 40, reps: 9, rir: 1 }],
      lastDate: "2026-11-28",
    },
    {
      ref: {
        id: "ex_cable_lateral", name: "Cable Lateral Raise", loading: "unilateral_per_side", equipment: "Cable", incrementKg: 1.25, pattern: "delts", compound: false, techniques: ["rest_pause"],
        muscles: "Side delts",
        cues: ["Cable behind you, lead with the elbow", "Stop at shoulder height"],
        alternatives: ["DB Lateral Raise", "Machine Lateral Raise"],
      },
      supersetGroup: "A",
      sets: [P("straight", 12, 15, 1, 0), P("straight", 12, 15, 1, 0), P("straight", 12, 15, 1, 0)],
      last: [{ loadKg: 7.5, reps: 14 }, { loadKg: 7.5, reps: 13 }, { loadKg: 7.5, reps: 12 }],
      lastDate: "2026-11-28",
    },
    {
      ref: {
        id: "ex_rope_pushdown", name: "Rope Pushdown", loading: "bilateral_total", equipment: "Cable", incrementKg: 2.5, pattern: "arms", compound: false, techniques: ["rest_pause"],
        muscles: "Triceps",
        cues: ["Elbows pinned to your sides", "Split the rope at the bottom"],
        alternatives: ["Straight Bar Pushdown", "Overhead Cable Extension"],
      },
      supersetGroup: "A",
      sets: [P("straight", 10, 12, 1, 90), P("straight", 10, 12, 1, 90), P("straight", 10, 12, 1, 90)],
      last: [{ loadKg: 32.5, reps: 12 }, { loadKg: 32.5, reps: 11 }, { loadKg: 32.5, reps: 10 }],
      lastDate: "2026-11-28",
    },
    {
      ref: {
        id: "ex_pullup", name: "Pull-up", loading: "bodyweight", bodyweightFraction: 1, equipment: "Bodyweight", incrementKg: 2.5, pattern: "pull", compound: true,
        muscles: "Lats · biceps",
        cues: ["Dead hang start", "Chest to the bar, not chin over"],
        alternatives: ["Assisted Pull-up", "Lat Pulldown"],
      },
      sets: [P("amrap", 6, 12, 1, 120), P("amrap", 6, 12, 1, 120)],
      last: [{ loadKg: 0, reps: 9 }, { loadKg: 0, reps: 8 }],
      lastDate: "2026-11-28",
    },
  ] satisfies ExercisePlan[],
};

/** What Rhys allows clients to change when they are short on time (per programme). */
export const timeFit: { allowed: FitMethod[]; minMinutes: number } = { allowed: FIT_ORDER, minMinutes: 25 };

/** The prescribed session in the shape the time fitter understands. */
export function fitBase(): FitExercise[] {
  return (workout.exercises as unknown as ExercisePlan[]).map((p) => ({
    id: p.ref.id, name: p.ref.name, pattern: p.ref.pattern, compound: p.ref.compound, techniques: p.ref.techniques,
    supersetGroup: p.supersetGroup, sets: p.sets.map((s, i) => ({ ...s, src: i })),
  }));
}
export const plannedMinutes = Math.round(estimateSeconds(fitBase()) / 60);

export const exerciseIndex: Record<string, ExerciseRef> = Object.fromEntries(workout.exercises.map((e) => [e.ref.id, e.ref]));

/** Older history for PR baselines (synthetic). */
export const history: LoggedSet[] = workout.exercises.flatMap((e, ei) =>
  e.last.map((l, i) => ({
    id: `h_${ei}_${i}`,
    exerciseId: e.ref.id,
    setIndex: i,
    type: e.sets[i]!.type,
    loadKg: l.loadKg,
    reps: l.reps,
    completedAt: `${e.lastDate}T10:00:00Z`,
  })),
);

export const lastSessionVolumeKg = 8120; // synthetic, for the "vs last time" comparison

export const nutrition: DayTypeTarget[] = [
  { id: "training", label: "Training day", daysPerWeek: 4, proteinG: 190, carbsG: 300, fatG: 70 },
  { id: "rest", label: "Rest day", daysPerWeek: 3, proteinG: 190, carbsG: 200, fatG: 70 },
];

export const targets = { steps: 10000, stepsToday: 6240, waterL: 3, cardio: null as null | string };

export interface Habit {
  id: string;
  label: string;
  detail?: string;
  done: boolean;
  progress?: { value: number; target: number; unit: string };
}

export const habits: Habit[] = [
  { id: "h_weigh", label: "Morning weigh-in", detail: "82.4kg logged 07:12", done: true },
  { id: "h_creatine", label: "Creatine", detail: "5g, any time", done: false },
  { id: "h_steps", label: "Steps", done: false, progress: { value: 6240, target: 10000, unit: "steps" } },
  { id: "h_bed", label: "In bed by 23:00", done: false },
];

export type DayState = "done" | "rest" | "today" | "upcoming" | "missed";
export const week: { d: string; date: number; label: string; state: DayState }[] = [
  { d: "M", date: 30, label: "Upper 1", state: "done" },
  { d: "T", date: 1, label: "Lower 1", state: "done" },
  { d: "W", date: 2, label: "Rest", state: "rest" },
  { d: "T", date: 3, label: "Upper 2", state: "done" },
  { d: "F", date: 4, label: "Lower 2", state: "done" },
  { d: "S", date: 5, label: "Upper 3", state: "today" },
  { d: "S", date: 6, label: "Rest", state: "upcoming" },
];

export const coachMessage = {
  from: "Rhys",
  at: "Fri 18:40",
  body: "Lower 2 numbers were class. Hack squat up 5kg in three weeks. Same again tomorrow on the incline: own the 80 before we move it.",
};

export const checkIn = { due: "Sunday", dueDate: "2026-12-06", type: "Weekly check-in", minutes: 6 };

export const recentWins = [
  { kind: "PR", text: "Hack squat 140kg × 8", when: "Tue" },
  { kind: "ON PLAN", text: "Every prescribed session for 5 weeks", when: "This week" },
];

/* ---------------- coach workspace ---------------- */

export type Flag = "checkin_due" | "missed_sessions" | "weight_off_trend" | "low_sleep" | "unread" | "new_pr" | "onboarding" | "phase_change";

export interface CoachClient {
  id: string;
  name: string;
  initials: string;
  phase: string;
  week: string;
  status: "active" | "onboarding" | "paused";
  training: number; // adherence 0..1 last 14 days
  nutrition: number | null;
  weightTrend: number[]; // 7 day rolling averages, last 8 weeks
  lastCheckIn: string;
  flags: Flag[];
  reason?: string;
  tags: string[];
}

const trend = (start: number, slope: number, wobble = 0.25) => Array.from({ length: 8 }, (_, i) => Math.round((start + slope * i + Math.sin(i * 1.7) * wobble) * 10) / 10);

export const coachClients: CoachClient[] = [
  { id: "c1", name: "Jamie Reid", initials: "JR", phase: "Growth", week: "6/16", status: "active", training: 1, nutrition: 0.86, weightTrend: trend(80.1, 0.3), lastCheckIn: "Sun", flags: ["checkin_due", "new_pr"], tags: ["growth", "online"] },
  { id: "c2", name: "Callum Fraser", initials: "CF", phase: "Fat loss", week: "9/12", status: "active", training: 0.5, nutrition: 0.62, weightTrend: trend(92.4, -0.05, 0.4), lastCheckIn: "8 days", flags: ["missed_sessions", "weight_off_trend"], reason: "2 sessions missed · weight flat 3 wks", tags: ["fat-loss"] },
  { id: "c3", name: "Priya Nair", initials: "PN", phase: "Photoshoot prep", week: "14/20", status: "active", training: 1, nutrition: 0.97, weightTrend: trend(61.8, -0.35), lastCheckIn: "Sat", flags: ["checkin_due", "phase_change"], reason: "Peak week starts in 6 days", tags: ["shoot", "online"] },
  { id: "c4", name: "Euan Campbell", initials: "EC", phase: "Maintenance", week: "3/6", status: "active", training: 0.83, nutrition: 0.74, weightTrend: trend(78.2, 0, 0.3), lastCheckIn: "Sat", flags: ["low_sleep"], reason: "Sleep under 6h for 5 nights", tags: ["glasgow-pt"] },
  { id: "c5", name: "Sophie Laird", initials: "SL", phase: "Fat loss", week: "4/14", status: "active", training: 1, nutrition: 0.91, weightTrend: trend(70.6, -0.4), lastCheckIn: "Fri", flags: ["unread", "new_pr"], tags: ["fat-loss", "online"] },
  { id: "c6", name: "Mark Boyle", initials: "MB", phase: "Recovery", week: "2/4", status: "active", training: 0.67, nutrition: null, weightTrend: trend(96.0, -0.1), lastCheckIn: "Thu", flags: ["unread"], reason: "Knee flare-up, asked about leg day", tags: ["injury"] },
  { id: "c7", name: "Ross Docherty", initials: "RD", phase: "Growth", week: "11/16", status: "active", training: 0.92, nutrition: 0.8, weightTrend: trend(74.3, 0.2), lastCheckIn: "Sat", flags: ["checkin_due"], tags: ["growth"] },
  { id: "c8", name: "Aileen McKay", initials: "AM", phase: "Onboarding", week: "—", status: "onboarding", training: 0, nutrition: null, weightTrend: [], lastCheckIn: "—", flags: ["onboarding"], reason: "Questionnaire done, programme not assigned", tags: ["new"] },
  { id: "c9", name: "David Kerr", initials: "DK", phase: "Fat loss", week: "7/12", status: "active", training: 0.94, nutrition: 0.88, weightTrend: trend(88.9, -0.45), lastCheckIn: "Fri", flags: ["new_pr"], tags: ["fat-loss", "over-40"] },
  { id: "c10", name: "Lewis Grant", initials: "LG", phase: "Growth", week: "2/16", status: "active", training: 0.75, nutrition: 0.7, weightTrend: trend(68.2, 0.05), lastCheckIn: "Sat", flags: ["checkin_due"], tags: ["growth"] },
  { id: "c11", name: "Hannah Bell", initials: "HB", phase: "Diet break", week: "1/2", status: "active", training: 1, nutrition: 0.93, weightTrend: trend(64.0, 0.1), lastCheckIn: "Sat", flags: [], tags: ["fat-loss"] },
  { id: "c12", name: "Graeme Watt", initials: "GW", phase: "Maintenance", week: "—", status: "paused", training: 0, nutrition: null, weightTrend: trend(84.0, 0), lastCheckIn: "3 wks", flags: [], reason: "Paused until 6 Jan (travel)", tags: ["paused"] },
];

export const coachCounts = { active: 38, onboarding: 2, paused: 1, checkinsToReview: 7, attention: 4, unread: 5, prsThisWeek: 14, phaseChanges: 3 };

export const reviewQueue = [
  { client: "Priya Nair", submitted: "Sat 09:14", flags: ["Peak week in 6 days", "Photos ×3"], est: "4 min" },
  { client: "Ross Docherty", submitted: "Sat 11:02", flags: ["Hunger 8/10"], est: "3 min" },
  { client: "Euan Campbell", submitted: "Sat 12:30", flags: ["Sleep 5.4h avg"], est: "3 min" },
  { client: "Lewis Grant", submitted: "Sat 15:47", flags: [], est: "2 min" },
];

/* ---------------- check-in form (synthetic; Rhys builds these in the coach app) ---------------- */

export type CheckinQuestion =
  | { id: string; kind: "number"; label: string; unit: string; help?: string; required?: boolean; prefill?: number; step?: number }
  | { id: string; kind: "scale"; label: string; low: string; high: string; required?: boolean }
  | { id: string; kind: "choice"; label: string; options: string[]; required?: boolean }
  | { id: string; kind: "text"; label: string; placeholder?: string; required?: boolean };

export interface CheckinForm {
  id: string;
  version: number;
  title: string;
  sections: { title: string; intro?: string; questions: CheckinQuestion[] }[];
  photos: { slots: { id: string; label: string }[]; extras: number };
}

export const checkinForm: CheckinForm = {
  id: "weekly",
  version: 3,
  title: "Weekly check-in",
  sections: [
    {
      title: "Numbers",
      questions: [
        { id: "avg_weight", kind: "number", label: "Average weight this week", unit: "kg", step: 0.1, prefill: 82.1, required: true, help: "Worked out from your 6 weigh-ins. Change it if something looks off." },
        { id: "waist", kind: "number", label: "Waist at the belly button", unit: "cm", step: 0.5, help: "Optional. Same spot, same time of day." },
        { id: "steps", kind: "number", label: "Average daily steps", unit: "steps", step: 100, prefill: 8740, help: "From your phone this week." },
      ],
    },
    {
      title: "How the week felt",
      intro: "1 is low, 10 is high. Go with your gut.",
      questions: [
        { id: "energy", kind: "scale", label: "Energy", low: "Flat", high: "Flying", required: true },
        { id: "sleep", kind: "scale", label: "Sleep quality", low: "Poor", high: "Great", required: true },
        { id: "hunger", kind: "scale", label: "Hunger", low: "Never hungry", high: "Starving", required: true },
        { id: "stress", kind: "scale", label: "Stress", low: "Calm", high: "Very stressed", required: true },
        { id: "training", kind: "scale", label: "Training performance", low: "Struggled", high: "Strong", required: true },
        { id: "digestion", kind: "choice", label: "Digestion", options: ["Normal", "Bloated", "Irregular", "Not great"] },
      ],
    },
    {
      title: "Nutrition",
      questions: [
        { id: "adherence", kind: "choice", label: "How close were you to your targets?", options: ["Spot on most days", "Close most days", "About half the week", "Rough week"], required: true },
        { id: "off_plan", kind: "text", label: "Any meals out or off-plan days?", placeholder: "e.g. Saturday dinner out, guessed the macros" },
      ],
    },
    {
      title: "In your words",
      questions: [
        { id: "win", kind: "text", label: "Biggest win this week", placeholder: "Big or small", required: true },
        { id: "struggle", kind: "text", label: "What got in the way?", placeholder: "Work, sleep, cravings, anything" },
        { id: "for_rhys", kind: "text", label: "Anything you want Rhys to look at?", placeholder: "Form, a niggle, a question" },
      ],
    },
  ],
  photos: { slots: [{ id: "front", label: "Front" }, { id: "side", label: "Side" }, { id: "back", label: "Back" }], extras: 6 },
};
