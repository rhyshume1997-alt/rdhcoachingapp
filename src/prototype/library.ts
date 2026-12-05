import type { LibraryExercise, PrevSet, SwapRule } from "@/domain/training/swaps";

/**
 * Synthetic exercise library for the prototype. Names are generic, cues are our own words.
 * No media is copied from anywhere: demos are links Rhys adds himself.
 */

const FORM_FIX = { url: "https://www.rdhcoaching.com/4-form-fix-checklist.html", label: "Form fix checklist" };

const x = (e: LibraryExercise) => e;

export const LIBRARY_LIST: LibraryExercise[] = [
  // squats
  x({ id: "ex_back_squat", name: "Barbell Back Squat", movement: "squat", primary: ["quads", "glutes"], secondary: ["adductors", "lower_back"], kit: "squat_rack", equipment: "Squat rack", loading: "bilateral_total", incrementKg: 2.5, pattern: "legs", compound: true,
    cues: ["Bar on your traps, brace before you unrack", "Knees follow your toes", "Same depth every rep"] }),
  x({ id: "ex_hack_squat", name: "Hack Squat", movement: "squat", primary: ["quads", "glutes"], secondary: ["adductors"], kit: "hack_squat", equipment: "Plate loaded", loading: "plate_loaded_per_side", incrementKg: 2.5, pattern: "legs", compound: true, techniques: ["rest_pause"],
    cues: ["Feet mid-platform, shoulder width", "Let your knees travel forward", "Control it down, don't bounce out of the bottom"] }),
  x({ id: "ex_pendulum_squat", name: "Pendulum Squat", movement: "squat", primary: ["quads", "glutes"], kit: "pendulum", equipment: "Plate loaded", loading: "plate_loaded_per_side", incrementKg: 2.5, pattern: "legs", compound: true, techniques: ["rest_pause"],
    cues: ["Back flat on the pad", "Sit as deep as you can keep tension", "Drive through the whole foot"] }),
  x({ id: "ex_leg_press", name: "45° Leg Press", movement: "squat", primary: ["quads", "glutes"], secondary: ["adductors"], kit: "leg_press", equipment: "Plate loaded", loading: "plate_loaded_per_side", incrementKg: 5, pattern: "legs", compound: true, techniques: ["rest_pause"],
    cues: ["Lower back stays on the pad", "Knees towards your chest, not out to the side", "Don't lock out hard at the top"] }),
  x({ id: "ex_smith_squat", name: "Smith Squat", movement: "squat", primary: ["quads", "glutes"], kit: "smith", equipment: "Smith machine", loading: "bilateral_total", incrementKg: 2.5, pattern: "legs", compound: true,
    cues: ["Feet slightly in front of the bar", "Sit straight down", "Brace like it's a free bar"] }),
  x({ id: "ex_belt_squat", name: "Belt Squat", movement: "squat", primary: ["quads", "glutes"], secondary: ["adductors"], kit: "belt_squat", equipment: "Machine", loading: "plate_loaded_per_side", incrementKg: 5, pattern: "legs", compound: true,
    cues: ["Belt low on your hips", "Stay upright", "Full depth, no rush"] }),
  x({ id: "ex_goblet_squat", name: "Goblet Squat", movement: "squat", primary: ["quads", "glutes"], kit: "dumbbells", equipment: "Dumbbell", loading: "bilateral_total", incrementKg: 2, pattern: "legs", compound: true,
    cues: ["DB held at your chest", "Elbows inside your knees at the bottom", "Sit down between your heels"] }),
  x({ id: "ex_bss", name: "Bulgarian Split Squat", movement: "lunge", primary: ["quads", "glutes"], kit: "dumbbells", equipment: "Dumbbells", loading: "per_hand_pair", incrementKg: 2, pattern: "legs", compound: true,
    cues: ["Back foot just for balance", "Front knee over the toes is fine", "Do your weaker leg first"] }),
  x({ id: "ex_leg_ext", name: "Leg Extension", movement: "knee_extension", primary: ["quads"], kit: "leg_extension", equipment: "Machine", loading: "bilateral_total", incrementKg: 5, pattern: "legs", compound: false, techniques: ["rest_pause"],
    cues: ["Knee lined up with the pivot", "Pause at the top", "Slow on the way down"] }),

  // incline presses
  x({ id: "ex_incline_smith", name: "Incline Smith Press", movement: "incline_press", primary: ["upper_chest"], secondary: ["front_delts", "triceps"], kit: "smith", equipment: "Smith machine", loading: "bilateral_total", incrementKg: 2.5, pattern: "push", compound: true, techniques: ["cluster"], demo: FORM_FIX,
    cues: ["Bench at 30°, bar to upper chest", "Shoulder blades pinned, 2 seconds down", "Stop 1 rep shy on the top set"] }),
  x({ id: "ex_incline_db", name: "Incline DB Press", movement: "incline_press", primary: ["upper_chest"], secondary: ["front_delts", "triceps"], kit: "dumbbells", equipment: "Dumbbells", loading: "per_hand_pair", incrementKg: 2, pattern: "push", compound: true,
    cues: ["Bench at 30°", "Dumbbells down to the sides of your chest", "Press up and slightly in"] }),
  x({ id: "ex_incline_machine", name: "Incline Machine Press", movement: "incline_press", primary: ["upper_chest"], secondary: ["front_delts", "triceps"], kit: "incline_press_machine", equipment: "Machine", loading: "bilateral_total", incrementKg: 5, pattern: "push", compound: true, techniques: ["cluster", "rest_pause"],
    cues: ["Seat so the handles line up with your upper chest", "Shoulder blades back", "Full stretch at the bottom"] }),
  x({ id: "ex_incline_bb", name: "Incline Barbell Press", movement: "incline_press", primary: ["upper_chest"], secondary: ["front_delts", "triceps"], kit: "incline_bench_rack", equipment: "Barbell", loading: "bilateral_total", incrementKg: 2.5, pattern: "push", compound: true,
    cues: ["Grip just outside shoulder width", "Touch high on the chest", "Use a spotter for the top set"] }),

  // shoulder presses
  x({ id: "ex_seated_db_press", name: "Seated DB Shoulder Press", movement: "vertical_press", primary: ["front_delts"], secondary: ["side_delts", "triceps"], kit: "dumbbells", equipment: "Dumbbells", loading: "per_hand_pair", incrementKg: 2, pattern: "push", compound: true, demo: FORM_FIX,
    cues: ["Bench one notch off upright", "Elbows slightly forward of the bar path", "Control the bottom, no bounce"] }),
  x({ id: "ex_machine_shoulder", name: "Machine Shoulder Press", movement: "vertical_press", primary: ["front_delts"], secondary: ["side_delts", "triceps"], kit: "shoulder_press_machine", equipment: "Machine", loading: "bilateral_total", incrementKg: 5, pattern: "push", compound: true, techniques: ["rest_pause"],
    cues: ["Handles start at chin height", "Back on the pad", "Don't let the stack touch between reps"] }),
  x({ id: "ex_smith_seated_press", name: "Smith Seated Press", movement: "vertical_press", primary: ["front_delts"], secondary: ["side_delts", "triceps"], kit: "smith", equipment: "Smith machine", loading: "bilateral_total", incrementKg: 2.5, pattern: "push", compound: true,
    cues: ["Bench so the bar clears your nose", "Bar to chin height", "Press straight up"] }),

  // rows
  x({ id: "ex_ct_row", name: "Chest Supported T-Bar Row", movement: "row", primary: ["upper_back", "lats"], secondary: ["rear_delts", "biceps"], kit: "tbar_row", equipment: "Plate loaded", loading: "plate_loaded_per_side", incrementKg: 2.5, pattern: "pull", compound: true, techniques: ["rest_pause"],
    cues: ["Chest stays on the pad", "Drive elbows back, pause 1s", "Full stretch at the bottom"] }),
  x({ id: "ex_cs_db_row", name: "Chest Supported DB Row", movement: "row", primary: ["upper_back", "lats"], secondary: ["rear_delts", "biceps"], kit: "dumbbells", equipment: "Dumbbells", loading: "per_hand_pair", incrementKg: 2, pattern: "pull", compound: true,
    cues: ["Bench at 30°, chest on the pad", "Pull to your hips", "Let your shoulders go forward at the bottom"] }),
  x({ id: "ex_cable_row", name: "Seated Cable Row", movement: "row", primary: ["upper_back", "lats"], secondary: ["biceps"], kit: "cable_row", equipment: "Cable", loading: "bilateral_total", incrementKg: 2.5, pattern: "pull", compound: true, techniques: ["rest_pause"],
    cues: ["Sit tall, don't rock", "Handle to your belly button", "Reach forward at the bottom"] }),
  x({ id: "ex_machine_row", name: "Machine Row", movement: "row", primary: ["upper_back", "lats"], secondary: ["rear_delts"], kit: "row_machine", equipment: "Machine", loading: "bilateral_total", incrementKg: 5, pattern: "pull", compound: true, techniques: ["rest_pause"],
    cues: ["Chest on the pad", "Lead with the elbows", "Squeeze, then let it stretch"] }),

  // lateral raises
  x({ id: "ex_cable_lateral", name: "Cable Lateral Raise", movement: "lateral_raise", primary: ["side_delts"], kit: "cable", equipment: "Cable", loading: "unilateral_per_side", incrementKg: 1.25, pattern: "delts", compound: false, techniques: ["rest_pause"],
    cues: ["Cable behind you, lead with the elbow", "Stop at shoulder height"] }),
  x({ id: "ex_db_lateral", name: "DB Lateral Raise", movement: "lateral_raise", primary: ["side_delts"], kit: "dumbbells", equipment: "Dumbbells", loading: "per_hand_pair", incrementKg: 1, pattern: "delts", compound: false, techniques: ["rest_pause"],
    cues: ["Slight lean forward", "Lead with the elbows", "Lighter than you think"] }),
  x({ id: "ex_machine_lateral", name: "Machine Lateral Raise", movement: "lateral_raise", primary: ["side_delts"], kit: "lateral_raise_machine", equipment: "Machine", loading: "bilateral_total", incrementKg: 2.5, pattern: "delts", compound: false, techniques: ["rest_pause"],
    cues: ["Shoulders in line with the pivots", "Push with the elbows, not the hands"] }),

  // triceps
  x({ id: "ex_rope_pushdown", name: "Rope Pushdown", movement: "elbow_extension", primary: ["triceps"], kit: "cable", equipment: "Cable", loading: "bilateral_total", incrementKg: 2.5, pattern: "arms", compound: false, techniques: ["rest_pause"],
    cues: ["Elbows pinned to your sides", "Split the rope at the bottom"] }),
  x({ id: "ex_bar_pushdown", name: "Straight Bar Pushdown", movement: "elbow_extension", primary: ["triceps"], kit: "cable", equipment: "Cable", loading: "bilateral_total", incrementKg: 2.5, pattern: "arms", compound: false, techniques: ["rest_pause"],
    cues: ["Elbows stay still", "Lock out every rep"] }),
  x({ id: "ex_db_overhead_ext", name: "DB Overhead Extension", movement: "elbow_extension", primary: ["triceps"], kit: "dumbbells", equipment: "Dumbbell", loading: "bilateral_total", incrementKg: 2, pattern: "arms", compound: false,
    cues: ["Sit with your back supported", "Elbows point forward, not out", "Deep stretch at the bottom"] }),
  x({ id: "ex_dip_machine", name: "Dip Machine", movement: "elbow_extension", primary: ["triceps"], secondary: ["chest"], kit: "dip_machine", equipment: "Machine", loading: "bilateral_total", incrementKg: 5, pattern: "arms", compound: false, techniques: ["rest_pause"],
    cues: ["Stay upright for triceps", "Full lockout"] }),

  // vertical pulls
  x({ id: "ex_pullup", name: "Pull-up", movement: "vertical_pull", primary: ["lats"], secondary: ["biceps", "upper_back"], kit: "pullup_bar", equipment: "Bodyweight", loading: "bodyweight", bodyweightFraction: 1, incrementKg: 2.5, pattern: "pull", compound: true,
    cues: ["Dead hang start", "Chest to the bar, not chin over"] }),
  x({ id: "ex_assisted_pullup", name: "Assisted Pull-up", movement: "vertical_pull", primary: ["lats"], secondary: ["biceps"], kit: "assisted_pullup", equipment: "Machine", loading: "assisted", bodyweightFraction: 1, incrementKg: 5, pattern: "pull", compound: true,
    cues: ["Use the least help you can", "Same full range as a pull-up"] }),
  x({ id: "ex_lat_pulldown", name: "Lat Pulldown", movement: "vertical_pull", primary: ["lats"], secondary: ["biceps", "upper_back"], kit: "lat_pulldown", equipment: "Cable", loading: "bilateral_total", incrementKg: 5, pattern: "pull", compound: true, techniques: ["rest_pause"],
    cues: ["Thighs locked under the pad", "Pull to your upper chest", "Let your arms go fully straight at the top"] }),
  x({ id: "ex_single_arm_pulldown", name: "Single Arm Cable Pulldown", movement: "vertical_pull", primary: ["lats"], kit: "cable", equipment: "Cable", loading: "unilateral_per_side", incrementKg: 1.25, pattern: "pull", compound: false,
    cues: ["Kneel or sit side-on", "Elbow down to your hip"] }),
];

export const LIBRARY: Record<string, LibraryExercise> = Object.fromEntries(LIBRARY_LIST.map((e) => [e.id, e]));

export const lib = (id: string): LibraryExercise => {
  const e = LIBRARY[id];
  if (!e) throw new Error(`No exercise ${id} in the library`);
  return e;
};

/** Rhys's picks (synthetic starting point; Rhys changes these in /coach/library). */
export const DEFAULT_SWAP_RULES: Record<string, SwapRule> = {
  ex_back_squat: { picks: ["ex_hack_squat", "ex_pendulum_squat", "ex_leg_press"], matches: true },
  ex_incline_smith: { picks: ["ex_incline_db", "ex_incline_machine"], matches: true },
  ex_seated_db_press: { picks: ["ex_machine_shoulder", "ex_smith_seated_press"], matches: true },
  ex_ct_row: { picks: ["ex_cs_db_row", "ex_cable_row"], matches: true },
  ex_cable_lateral: { picks: ["ex_db_lateral", "ex_machine_lateral"], matches: true },
  ex_rope_pushdown: { picks: ["ex_bar_pushdown", "ex_db_overhead_ext"], matches: true },
  ex_pullup: { picks: ["ex_lat_pulldown", "ex_assisted_pullup"], matches: false },
};

/** The demo client's last time on some of the alternatives (working sets only). Synthetic. */
export const ALT_HISTORY: Record<string, { date: string; sets: PrevSet[] }> = {
  ex_incline_db: { date: "2026-10-31", sets: [{ loadKg: 32, reps: 9, rir: 1 }, { loadKg: 28, reps: 10, rir: 2 }, { loadKg: 28, reps: 9, rir: 2 }] },
  ex_machine_shoulder: { date: "2026-11-07", sets: [{ loadKg: 55, reps: 10, rir: 1 }, { loadKg: 55, reps: 9, rir: 1 }] },
  ex_lat_pulldown: { date: "2026-11-14", sets: [{ loadKg: 70, reps: 10, rir: 1 }, { loadKg: 70, reps: 9, rir: 1 }] },
  ex_db_lateral: { date: "2026-11-21", sets: [{ loadKg: 10, reps: 15 }, { loadKg: 10, reps: 13 }, { loadKg: 10, reps: 12 }] },
};
