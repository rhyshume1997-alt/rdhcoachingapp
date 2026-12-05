import type { CheckinTemplate, CoachSetup, HabitDef, Question } from "@/domain/coaching/plans";

/**
 * Starter tiers for the prototype. The names are Rhys's (first three) and suggestions (last
 * three). The questions and habits are placeholders: Rhys replaces them in /coach/setup.
 */

const PUBLISHED_AT = "2026-11-02T09:00:00Z";

const q = (id: string, rest: Omit<Question, "id" | "required"> & { required?: boolean }): Question => ({ id, required: false, ...rest });

const numbers = (extra: Question[] = []): Question[] => [
  q("avg_weight", { kind: "number", label: "Average weight this week", unit: "kg", prefillFrom: "weight_avg", required: true, help: "Worked out from your weigh-ins. If it looks off, change it." }),
  q("steps", { kind: "number", label: "Average daily steps", unit: "steps", prefillFrom: "steps_avg", help: "Pulled from your phone." }),
  ...extra,
];

const photos = (extras: number) => ({ slots: [{ id: "front", label: "Front" }, { id: "side", label: "Side" }, { id: "back", label: "Back" }], extras });

const level1: CheckinTemplate = {
  title: "Weekly check-in",
  dueDay: 7,
  sections: [
    { id: "s_numbers", title: "Numbers", questions: numbers() },
    {
      id: "s_week",
      title: "Your week",
      intro: "1 is low, 10 is high. First number that comes into your head.",
      questions: [
        q("energy", { kind: "scale", label: "Energy", low: "Flat", high: "Flying", required: true }),
        q("sleep", { kind: "scale", label: "Sleep", low: "Rubbish", high: "Great", required: true }),
        q("hunger", { kind: "scale", label: "Hunger", low: "Not hungry", high: "Starving", required: true }),
        q("adherence", { kind: "choice", label: "How close were you to your numbers?", options: ["Bang on most days", "Close most days", "About half the week", "Rough week, honestly"], required: true }),
      ],
    },
    {
      id: "s_words",
      title: "In your words",
      questions: [
        q("win", { kind: "text", label: "Best thing about this week?", placeholder: "Big or small, it counts", required: true }),
        q("for_rhys", { kind: "text", label: "Anything you want me to look at?", placeholder: "Form, a niggle, a question" }),
      ],
    },
  ],
  photos: photos(3),
};

const level2: CheckinTemplate = {
  title: "Weekly check-in",
  dueDay: 7,
  sections: [
    { id: "s_numbers", title: "Numbers", questions: numbers([q("waist", { kind: "number", label: "Waist at the belly button", unit: "cm", help: "Same spot, same time of day." })]) },
    {
      id: "s_week",
      title: "How the week felt",
      intro: "1 is low, 10 is high. First number that comes into your head.",
      questions: [
        q("energy", { kind: "scale", label: "Energy", low: "Flat", high: "Flying", required: true }),
        q("sleep", { kind: "scale", label: "Sleep", low: "Rubbish", high: "Great", required: true }),
        q("hunger", { kind: "scale", label: "Hunger", low: "Not hungry", high: "Starving", required: true }),
        q("stress", { kind: "scale", label: "Stress", low: "Chilled", high: "Through the roof", required: true }),
        q("training", { kind: "scale", label: "Training", low: "Struggled", high: "Strong", required: true }),
        q("digestion", { kind: "choice", label: "Digestion", options: ["Normal", "Bloated", "All over the place"] }),
      ],
    },
    {
      id: "s_food",
      title: "Food",
      questions: [
        q("adherence", { kind: "choice", label: "How close were you to your numbers?", options: ["Bang on most days", "Close most days", "About half the week", "Rough week, honestly"], required: true }),
        q("off_plan", { kind: "text", label: "Any meals out or nights off?", placeholder: "Saturday dinner out, guessed it" }),
      ],
    },
    {
      id: "s_words",
      title: "In your words",
      questions: [
        q("win", { kind: "text", label: "Best thing about this week?", placeholder: "Big or small, it counts", required: true }),
        q("struggle", { kind: "text", label: "What got in the way?", placeholder: "Work, sleep, the kids, cravings" }),
        q("for_rhys", { kind: "text", label: "Anything you want me to look at?", placeholder: "Form, a niggle, a question" }),
      ],
    },
  ],
  photos: photos(6),
};

const level3: CheckinTemplate = {
  title: "Weekly check-in",
  dueDay: 7,
  sections: [
    {
      id: "s_numbers",
      title: "Numbers",
      questions: numbers([
        q("waist", { kind: "number", label: "Waist at the belly button", unit: "cm", required: true, help: "Same spot, same time of day." }),
        q("hips", { kind: "number", label: "Hips at the widest point", unit: "cm" }),
        q("sleep_hours", { kind: "number", label: "Average sleep a night", unit: "hours", required: true }),
        q("cardio", { kind: "number", label: "Cardio this week", unit: "minutes" }),
      ]),
    },
    {
      id: "s_week",
      title: "How the week felt",
      intro: "1 is low, 10 is high. First number that comes into your head.",
      questions: [
        q("energy", { kind: "scale", label: "Energy", low: "Flat", high: "Flying", required: true }),
        q("sleep", { kind: "scale", label: "Sleep quality", low: "Rubbish", high: "Great", required: true }),
        q("hunger", { kind: "scale", label: "Hunger", low: "Not hungry", high: "Starving", required: true }),
        q("stress", { kind: "scale", label: "Stress", low: "Chilled", high: "Through the roof", required: true }),
        q("recovery", { kind: "scale", label: "Recovery between sessions", low: "Still sore", high: "Fresh", required: true }),
        q("motivation", { kind: "scale", label: "Motivation", low: "Dragging myself in", high: "Can't wait", required: true }),
        q("digestion", { kind: "choice", label: "Digestion", options: ["Normal", "Bloated", "All over the place"], required: true }),
      ],
    },
    {
      id: "s_training",
      title: "Training",
      questions: [
        q("sessions", { kind: "choice", label: "Sessions done", options: ["All of them", "Missed one", "Missed two or more"], required: true }),
        q("stalled", { kind: "text", label: "Any lifts stall or go backwards?", placeholder: "Which lift, and what happened" }),
        q("niggles", { kind: "text", label: "Any pain or niggles?", placeholder: "Where, when it started, what makes it worse" }),
      ],
    },
    {
      id: "s_food",
      title: "Food",
      questions: [
        q("adherence", { kind: "choice", label: "How close were you to your numbers?", options: ["Bang on most days", "Close most days", "About half the week", "Rough week, honestly"], required: true }),
        q("off_plan", { kind: "text", label: "Any meals out or nights off?", placeholder: "Saturday dinner out, guessed it" }),
        q("food_change", { kind: "text", label: "Anything you'd change about your food?", placeholder: "Meals you're bored of, times that don't work" }),
      ],
    },
    {
      id: "s_words",
      title: "In your words",
      questions: [
        q("win", { kind: "text", label: "Best thing about this week?", placeholder: "Big or small, it counts", required: true }),
        q("struggle", { kind: "text", label: "What got in the way?", placeholder: "Work, sleep, the kids, cravings" }),
        q("next_week", { kind: "text", label: "Anything coming up next week I should know about?", placeholder: "Holiday, nights out, a busy week at work" }),
        q("for_rhys", { kind: "text", label: "Anything you want me to look at?", placeholder: "Form, a niggle, a question" }),
      ],
    },
  ],
  photos: photos(6),
};

/** The Athlete: The Standard, plus what their sport or event is taking out of them. */
const athlete: CheckinTemplate = {
  ...level2,
  sections: [
    ...level2.sections.slice(0, 2),
    {
      id: "s_sport",
      title: "Your sport",
      intro: "So the gym fits round it, not the other way round.",
      questions: [
        q("sport_sessions", { kind: "number", label: "Sport or event sessions this week", unit: "sessions", required: true }),
        q("sport_load", { kind: "scale", label: "How hard was it overall?", low: "Easy week", high: "Battered", required: true }),
        q("sport_next", { kind: "text", label: "Any games, races or events coming up?", placeholder: "Date and what it is" }),
      ],
    },
    ...level2.sections.slice(2),
  ],
};

/** The Prep: The Performer, with the extra detail a shoot or show needs. */
const prep: CheckinTemplate = {
  ...level3,
  sections: [
    ...level3.sections.slice(0, 1),
    {
      id: "s_prep",
      title: "Prep",
      questions: [
        q("weeks_out", { kind: "number", label: "Weeks out", unit: "weeks", required: true }),
        q("pump", { kind: "scale", label: "How full do you look in the gym?", low: "Flat", high: "Full", required: true }),
        q("cravings", { kind: "scale", label: "Cravings", low: "None", high: "Constant", required: true }),
        q("posing", { kind: "number", label: "Posing practice this week", unit: "minutes" }),
      ],
    },
    ...level3.sections.slice(1),
  ],
};

/** The Inner Circle: The Performer, plus what to cover on our call. */
const inner: CheckinTemplate = {
  ...level3,
  sections: [
    ...level3.sections,
    {
      id: "s_call",
      title: "Our call",
      questions: [
        q("call_topics", { kind: "text", label: "What do you want to cover on our call?", placeholder: "Anything, big or small", required: true }),
      ],
    },
  ],
};

const h = (id: string, rest: Omit<HabitDef, "id" | "days"> & { days?: number[] }): HabitDef => ({ id, days: [], ...rest });

const habits1: HabitDef[] = [
  h("h_weigh", { label: "Weigh in", detail: "First thing, after the toilet, before food", kind: "tick" }),
  h("h_steps", { label: "Steps", kind: "target", target: 8000, unit: "steps" }),
  h("h_water", { label: "Water", kind: "target", target: 2, unit: "L" }),
  h("h_protein", { label: "Protein at every meal", kind: "tick" }),
];

const habits2: HabitDef[] = [
  h("h_weigh", { label: "Weigh in", detail: "First thing, after the toilet, before food", kind: "tick" }),
  h("h_creatine", { label: "Creatine", detail: "5g, any time", kind: "tick" }),
  h("h_steps", { label: "Steps", kind: "target", target: 10000, unit: "steps" }),
  h("h_bed", { label: "In bed by 23:00", kind: "tick", days: [7, 1, 2, 3, 4] }),
];

const habits3: HabitDef[] = [
  h("h_weigh", { label: "Weigh in", detail: "First thing, after the toilet, before food", kind: "tick" }),
  h("h_creatine", { label: "Creatine", detail: "5g, any time", kind: "tick" }),
  h("h_steps", { label: "Steps", kind: "target", target: 12000, unit: "steps" }),
  h("h_water", { label: "Water", kind: "target", target: 3, unit: "L" }),
  h("h_sleep", { label: "Sleep", kind: "target", target: 7.5, unit: "hours" }),
  h("h_mobility", { label: "10 minutes mobility", detail: "Before you train", kind: "tick", days: [1, 2, 4, 5] }),
];

const habitsAthlete: HabitDef[] = [
  ...habits2.filter((x) => x.id !== "h_steps"),
  h("h_steps", { label: "Steps", detail: "Sport counts towards it", kind: "target", target: 8000, unit: "steps" }),
  h("h_carbs_around", { label: "Carbs before your sport session", kind: "tick" }),
];

const habitsPrep: HabitDef[] = [
  ...habits3,
  h("h_posing", { label: "Posing practice", detail: "10 minutes", kind: "tick", days: [1, 3, 5, 7] }),
];

const habitsInner: HabitDef[] = [...habits3];

const pub = <T,>(body: T, version: number) => ({ published: { version, publishedAt: PUBLISHED_AT, body }, draft: null });

export const DEFAULT_SETUP: CoachSetup = {
  tiers: [
    { id: "tier_1", name: "The Foundation", blurb: "New to proper training. Keep it simple." },
    { id: "tier_2", name: "The Standard", blurb: "Training a while. Ready for more detail." },
    { id: "tier_3", name: "The Performer", blurb: "Experienced. The full picture every week." },
    { id: "tier_4", name: "The Athlete", blurb: "Gym alongside a sport or an event." },
    { id: "tier_5", name: "The Prep", blurb: "Prepping for a shoot or a show." },
    { id: "tier_6", name: "The Inner Circle", blurb: "The closest coaching. Calls as well as check-ins." },
  ],
  plans: {
    tier_1: { checkin: pub(level1, 2), habits: pub(habits1, 1) },
    tier_2: { checkin: pub(level2, 4), habits: pub(habits2, 3) },
    tier_3: { checkin: pub(level3, 2), habits: pub(habits3, 2) },
    tier_4: { checkin: pub(athlete, 1), habits: pub(habitsAthlete, 1) },
    tier_5: { checkin: pub(prep, 1), habits: pub(habitsPrep, 1) },
    tier_6: { checkin: pub(inner, 1), habits: pub(habitsInner, 1) },
  },
  clientTier: {
    c1: "tier_2", c2: "tier_1", c3: "tier_5", c4: "tier_6", c5: "tier_2", c6: "tier_1",
    c7: "tier_3", c8: "tier_1", c9: "tier_2", c10: "tier_4", c11: "tier_2", c12: "tier_1",
  },
};

/** What the app already knows about the demo client this week (used for prefilled answers). */
export const DEMO_WEEK = { weight_avg: 82.1, steps_avg: 8740 } as const;
