import "server-only";
import type { ReplyExtras } from "@/domain/coaching/checkin-insights";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuidFrom } from "../crypto";
import { londonDate } from "../env";
import { listExercises, loadTargets, readVersion, type LiveExercise, type Targets } from "./coach";
import type { CheckinTemplate, HabitDef } from "@/domain/coaching/plans";
import { checkinDueDates, habitDoneBy, habitsForDay, weekdayOf } from "@/domain/coaching/plans";
import { fromDbSetType, toDbSetType, type ProgrammeBody } from "@/domain/coaching/programme";
import type { ExercisePlan } from "@/domain/training/session-plan";
import type { LoggedSet, SetPrescription, SetType } from "@/domain/training/types";
import type { PrevSet, SwapRule } from "@/domain/training/swaps";
import type { FitMethod } from "@/domain/training/time-fit";
import { cleanAnswers, mergeForm, snapshotFor } from "@/domain/coaching/client-questions";
import { canEditHabitDay, habitEditableDays, type HabitEntryIn } from "@/domain/coaching/habit-days";
import { linkedPrefill, writeLinkedAnswers } from "./daily";
import { uniqueHabits } from "@/domain/coaching/client-habits";
import { habitsFor, readTweak } from "./questions";
import { needsRhys } from "@/domain/coaching/auto-messages";
import type { FocusView } from "@/domain/coaching/published-focus";
import { focusesIn } from "./focus";
import { noteActivity } from "./reminders";
import type { HabitChange } from "@/domain/coaching/coach-alerts";
import { eatenFrom, entryProblems, toEntry, type EntryKind, type FoodEntry } from "@/domain/nutrition/food-left";
import { RECENT_DAYS, recentFoods, type RecentFood, type RecentRow } from "@/domain/nutrition/recent-foods";

/**
 * Everything a client reads and writes. Every function runs through asUser(client): RLS limits
 * it to their own rows and to what Rhys has published for them.
 */

export type ClientWho = Who & { clientId: string };

/* ------------------------------ dates ------------------------------ */

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const mondayOf = (iso: string) => addDays(iso, 1 - weekdayOf(iso));

/* ------------------------------ plan for my tier ------------------------------ */

export interface MyPlan {
  checkin: { versionId: string; version: number; body: CheckinTemplate } | null;
  habits: { versionId: string; version: number; body: HabitDef[] } | null;
}
/** The tier's check-in as published (the client's own questions are merged where it's asked), and their habits with their own changes on. */
async function myPlan(c: Tx, clientId: string): Promise<MyPlan> {
  const ci = await one<{ id: string; version: number; body: CheckinTemplate }>(c, "select v.id, v.version, v.body from checkin_template_version v where v.status = 'published' and on_tier(v.tier_id)");
  return { checkin: ci ? { versionId: ci.id, version: ci.version, body: ci.body } : null, habits: await habitsFor(c, clientId) };
}

/* ------------------------------ today ------------------------------ */

export type CheckinState = "upcoming" | "due" | "late" | "sent" | "none";
export interface WorkoutSummary { id: string; title: string; subtitle: string | null; exercises: number; position: number; firstCue?: { name: string; note: string } | null }
export interface HabitRow { def: HabitDef; done: boolean; value: number | null; last: number | null }
export interface HabitDayView { day: string; completed: boolean; habits: HabitRow[] }
export interface Today {
  name: string; today: string; status: string;
  plan: MyPlan;
  /** `last`: the number they wrote on an earlier day (a weigh-in, steps), to start the box from. It isn't saved for today until they tap. */
  habits: HabitRow[];
  /** today and the two days before it, oldest first: what they can fill in and which they've completed */
  habitDays: HabitDayView[];
  workouts: WorkoutSummary[];
  next: WorkoutSummary | null;
  doneToday: { id: string; title: string } | null;
  active: { id: string; title: string; templateId: string } | null;
  week: { date: string; trained: boolean }[];
  sessionsThisWeek: number;
  checkin: { state: CheckinState; dueOn: string | null; minutes: number };
  reply: { dueOn: string; text: string; at: string; extras: ReplyExtras | null; focus?: FocusView | null } | null;
  targets: Targets | null;
  foodToday: { proteinG: number | null; carbsG: number | null; fatG: number | null; kcal: number | null } | null;
}

/**
 * The workout after the last one done, going round the programme in order (A, B, C, back to A).
 * "Done" is finished, or left without tapping Finish for 18 hours with sets logged, so forgetting
 * to tap Finish never keeps someone on the same workout. Picking one out of order on Train moves
 * the order on from there.
 */
async function nextWorkout(c: Tx, workouts: WorkoutSummary[]): Promise<WorkoutSummary | null> {
  if (!workouts.length) return null;
  const last = await one<{ position: number | null; title: string }>(c, `
    select t.position, s.title_snapshot title from workout_session s left join workout_template t on t.id = s.workout_template_id
     where s.status = 'finished'
        or (s.status = 'active' and s.started_at <= now() - interval '18 hours'
            and exists (select 1 from logged_set l where l.session_id = s.id and l.completed_at is not null))
     order by s.started_at desc limit 1`);
  if (!last) return workouts[0]!;
  // by place in the programme; a workout from an older version that's gone is matched by name
  let i = last.position != null ? workouts.findIndex((w) => w.position === last.position) : -1;
  if (i < 0) i = workouts.findIndex((w) => w.title === last.title);
  return i < 0 ? workouts[0]! : workouts[(i + 1) % workouts.length]!;
}

/** A session started in the last 18 hours and not finished: the one to carry on with. */
async function activeSession(c: Tx) {
  return one<{ id: string; title: string; templateId: string }>(c, "select id, title_snapshot title, workout_template_id \"templateId\" from workout_session where status = 'active' and started_at > now() - interval '18 hours' order by started_at desc limit 1");
}

/** One workout's exercises as planned, for the Train tabs. */
export interface TrainWorkoutPlan { id: string; items: { name: string; sets: ProgrammeBody["workouts"][number]["exercises"][number]["sets"]; supersetGroup?: string }[] }

/** The Train tab: the programme, which workout is next, and which one is in progress. */
export async function trainList(who: ClientWho) {
  return asUser(who, async (c) => {
    const workouts = await myWorkouts(c);
    const [next, active] = [await nextWorkout(c, workouts), await activeSession(c)];
    // what's in each workout, for the tabs on Train: names and planned sets, nothing logged
    const v = await one<{ id: string; name: string; time_fit: ProgrammeBody["timeFit"] }>(c, `
      select v.id, p.name, p.time_fit from programme_version v join programme p on p.id = v.programme_id and p.active where v.status = 'published' limit 1`);
    const body = v ? await readVersion(c, v.id, v.name, v.time_fit) : null;
    const names = new Map((body ? await listExercises(who, c) : []).map((e) => [e.id, e.name]));
    const plans: TrainWorkoutPlan[] = workouts.map((w, i) => ({
      id: w.id,
      items: (body?.workouts[i]?.exercises ?? []).filter((e) => names.has(e.exerciseId)).map((e) => ({ name: names.get(e.exerciseId)!, sets: e.sets, ...(e.supersetGroup ? { supersetGroup: e.supersetGroup } : {}) })),
    }));
    return { workouts, plans, nextId: next?.id ?? null, activeTemplateId: active?.templateId ?? null };
  });
}

export async function getToday(who: ClientWho): Promise<Today> {
  const today = londonDate();
  return asUser(who, async (c) => {
    const me = (await one<{ name: string; status: string }>(c, "select preferred_name name, status::text status from client where id = $1", [who.clientId]))!;
    const plan = await myPlan(c, who.clientId);
    const habitDays = await habitDayViews(c, who.clientId, today, plan.habits?.body ?? null);
    const habits = habitDays[habitDays.length - 1]!.habits;
    const workouts = await myWorkouts(c);
    const next = await nextWorkout(c, workouts);
    const doneToday = await one<{ id: string; title: string }>(c, "select id, title_snapshot title from workout_session where status = 'finished' and (started_at at time zone 'Europe/London')::date = $1 order by started_at desc limit 1", [today]);
    const active = await activeSession(c);
    const monday = mondayOf(today);
    const trainedDays = new Set((await all<{ d: string }>(c, "select distinct to_char((started_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') d from workout_session where status = 'finished' and started_at >= ($1::date - 1)", [monday])).map((r) => r.d));
    const week = Array.from({ length: 7 }, (_, i) => { const d = addDays(monday, i); return { date: d, trained: trainedDays.has(d) }; });
    let checkin: Today["checkin"] = { state: "none", dueOn: null, minutes: 0 };
    if (plan.checkin) {
      const dueOn = addDays(monday, plan.checkin.body.dueDay - 1);
      const sent = await one(c, "select 1 from checkin where status = 'submitted' and due_on = $1", [dueOn]);
      const qs = mergeForm(plan.checkin.body, await readTweak(c, who.clientId, "checkin")).sections.reduce((n, s) => n + s.questions.length, 0);
      checkin = { state: sent ? "sent" : today < dueOn ? "upcoming" : today === dueOn ? "due" : "late", dueOn, minutes: Math.max(3, Math.round(qs * 0.4 + plan.checkin.body.photos.slots.length * 0.5)) };
    }
    const replied = await one<{ id: string; dueOn: string; text: string; at: string; extras: ReplyExtras | null }>(c, "select id, to_char(due_on, 'YYYY-MM-DD') \"dueOn\", coach_reply text, to_char(reviewed_at, 'YYYY-MM-DD') at, reply_extras extras from checkin where coach_reply is not null order by reviewed_at desc limit 1");
    const reply = replied && { ...replied, focus: (await focusesIn(c, [replied.id]))[replied.id] ?? null };
    const targets = (await loadTargets(who, who.clientId, c))?.targets ?? null;
    const food = await one<{ protein_g: number | null; carbs_g: number | null; fat_g: number | null; kcal: number | null }>(c, "select protein_g, carbs_g, fat_g, coalesce(kcal, coalesce(protein_g,0)*4 + coalesce(carbs_g,0)*4 + coalesce(fat_g,0)*9) kcal from nutrition_log where day = $1", [today]);
    return {
      name: me.name, today, status: me.status, plan, habits, habitDays, workouts, next, doneToday, active, week,
      sessionsThisWeek: week.filter((d) => d.trained).length, checkin, reply, targets,
      foodToday: food ? { proteinG: food.protein_g, carbsG: food.carbs_g, fatG: food.fat_g, kcal: food.kcal } : null,
    };
  });
}

async function myWorkouts(c: Tx): Promise<WorkoutSummary[]> {
  return all<WorkoutSummary>(c, `
    select t.id, t.title, t.subtitle, t.position, (select count(*)::int from workout_exercise e where e.workout_template_id = t.id) exercises,
           (select case when nullif(trim(e.coach_note), '') is not null then json_build_object('name', x.name, 'note', e.coach_note) end
              from workout_exercise e join exercise x on x.id = e.exercise_id
             where e.workout_template_id = t.id order by e.position limit 1) "firstCue"
      from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published'
      join programme p on p.id = v.programme_id and p.active
     order by t.position`);
}

/** Habits for each day they can still edit, with what's saved. Habits come through habitsFor() (the plan passed in), ticks stay keyed by habit id. */
async function habitDayViews(c: Tx, clientId: string, today: string, body: HabitDef[] | null): Promise<HabitDayView[]> {
  const days = habitEditableDays(today);
  const logs = await all<{ day: string; habit_key: string; done: boolean; value: string | null }>(c,
    "select to_char(day, 'YYYY-MM-DD') \"day\", habit_key, done, value::text from habit_log where client_id = $1 and day >= $2 and day <= $3", [clientId, days[0], today]);
  // every number they wrote in the last 90 days (their own rows only), to start a box from
  const nums = await all<{ day: string; habit_key: string; value: string }>(c,
    "select to_char(day, 'YYYY-MM-DD') \"day\", habit_key, value::text from habit_log where client_id = $1 and day <= $2 and day > $2::date - 93 and value is not null order by day desc", [clientId, today]);
  const completed = new Set((await all<{ day: string }>(c, "select to_char(day, 'YYYY-MM-DD') \"day\" from habit_day_done where client_id = $1 and day >= $2 and day <= $3", [clientId, days[0], today])).map((r) => r.day));
  // a number already given as the daily answer that shares this box (asked once) shows here too
  const given = body ? await linkedPrefill(c, clientId, days) : new Map<string, number>();
  return days.map((day) => ({
    day,
    completed: completed.has(day),
    habits: body ? uniqueHabits(habitsForDay(body, weekdayOf(day))).map((def) => {
      const l = logs.find((x) => x.day === day && x.habit_key === def.id);
      const prev = def.kind === "tick" ? undefined : nums.find((x) => x.habit_key === def.id && x.day < day);
      const value = l?.value != null ? Number(l.value) : given.get(`${day}|${def.id}`) ?? null;
      return { def, done: !!l?.done, value, last: prev ? Number(prev.value) : null };
    }) : [],
  }));
}

/* ------------------------------ habits and food ------------------------------ */

export async function stepHabitToday(who: ClientWho, day: string) {
  return asUser(who, async c => {
    const plan = await myPlan(c, who.clientId);
    const due = habitsForDay(plan.habits?.body ?? [], weekdayOf(day))
      .filter(h => h.kind !== "tick" && /^steps?$/i.test(h.unit?.trim() ?? ""));
    return due.length === 1 ? due[0]!.id : null;
  });
}

export async function setHabit(who: ClientWho, habitKey: string, done: boolean, value: number | null, day = londonDate()): Promise<{ ok: boolean; error?: string }> {
  return saveHabitDay(who, day, [{ habitKey, done, value }], false);
}

/**
 * Saves a day's habits as the client has them (Save), and with `complete` also marks the day finished
 * (Complete for the day). Today and the two days before only, London dates: Postgres checks it too. The
 * server decides what counts: number habits tick themselves from the number (target reached, or a
 * weigh-in written), a plain tick takes what they tapped. Only habits due on that weekday on the plan
 * from habitsFor() are kept, keyed by habit id. All or none, so a retry is harmless.
 */
export async function saveHabitDay(who: ClientWho, day: string, entries: HabitEntryIn[], complete: boolean): Promise<{ ok: true; day: HabitDayView; change: HabitChange } | { ok: false; error: string }> {
  const today = londonDate();
  if (typeof day !== "string" || !canEditHabitDay(today, day)) return { ok: false, error: "You can only fill in today and the last two days." };
  if (!Array.isArray(entries) || entries.length > 60) return { ok: false, error: "Something's off with those habits." };
  for (const e of entries) {
    if (typeof e?.habitKey !== "string" || e.habitKey.length > 60) return { ok: false, error: "Unknown habit." };
    if (e.value != null && !(Number.isFinite(e.value) && e.value >= 0 && e.value <= 100_000)) return { ok: false, error: "That number's out of range." };
  }
  return asUser(who, async (c) => {
    const plan = await myPlan(c, who.clientId);
    if (!plan.habits) return { ok: false as const, error: "There are no habits on your plan." };
    const due = new Map(habitsForDay(plan.habits.body, weekdayOf(day)).map((h) => [h.id, h]));
    const seen = new Set<string>();
    // what was there before, so Rhys only hears about what actually changed
    await c.query("select pg_advisory_xact_lock(hashtext('rdh.habits'), hashtext($1))", [`${who.clientId}:${day}`]);
    const rows = () => all<{ k: string; done: boolean; value: string | null }>(c, "select habit_key k, done, value::text from habit_log where client_id = $1 and day = $2", [who.clientId, day]);
    const before = new Map((await rows()).map((r) => [r.k, r]));
    for (const e of entries) {
      const def = due.get(e.habitKey);
      if (!def || seen.has(e.habitKey)) return { ok: false as const, error: "That habit isn't on your plan for that day." };
      seen.add(e.habitKey);
      // a number decides it for number habits: the target reached, or a weigh-in written down
      const value = def.kind === "tick" ? null : e.value;
      const done = def.kind === "tick" ? !!e.done : habitDoneBy(def, value);
      // nothing saved and nothing to save: no row
      if (!done && value == null) {
        await c.query("update habit_log set done = false, value = null, plan_version_id = $4 where client_id = $1 and day = $2 and habit_key = $3", [who.clientId, day, e.habitKey, plan.habits.versionId]);
        continue;
      }
      await c.query(`insert into habit_log (client_id, day, habit_key, plan_version_id, done, value) values ($1,$2,$3,$4,$5,$6)
        on conflict (client_id, day, habit_key) do update set done = excluded.done, value = excluded.value, plan_version_id = excluded.plan_version_id`,
        [who.clientId, day, e.habitKey, plan.habits.versionId, done, value]);
    }
    // a number that shares its box with a daily question is saved as that day's answer too
    await writeLinkedAnswers(c, who.clientId, day, entries.filter((e) => due.get(e.habitKey)?.kind !== "tick").map((e) => ({ habitKey: e.habitKey, value: e.value })));
    if (complete) await c.query("insert into habit_day_done (client_id, day) values ($1, $2) on conflict (client_id, day) do nothing", [who.clientId, day]);
    const view = (await habitDayViews(c, who.clientId, today, plan.habits.body)).find((d) => d.day === day)!;
    const now = new Map((await rows()).map((r) => [r.k, r]));
    const doneIn = (m: typeof now) => [...due.keys()].filter((k) => m.get(k)?.done).length;
    let ticks = 0, measures = 0;
    for (const [k, def] of due) {
      const was = before.get(k), is = now.get(k);
      if (!!was?.done === !!is?.done && (was?.value ?? null) === (is?.value ?? null)) continue;
      if (def.kind === "log") measures += 1; else ticks += 1;
    }
    const change: HabitChange = { day, ticks, measures, done: doneIn(now), due: due.size, wasAll: due.size > 0 && doneIn(before) === due.size };
    return { ok: true as const, day: view, change };
  });
}

/**
 * "Copy the day's totals": one total for today that replaces anything logged bit by bit. It's stored
 * as a 'total' entry, so the day total (nutrition_log) is always the sum of the entries.
 */
export async function logFood(who: ClientWho, v: { proteinG: number | null; carbsG: number | null; fatG: number | null }): Promise<{ ok: boolean; error?: string }> {
  for (const n of [v.proteinG, v.carbsG, v.fatG]) if (n != null && !(Number.isInteger(n) && n >= 0 && n <= 2000)) return { ok: false, error: "Use whole grams, 0 to 2000." };
  const today = londonDate();
  return asUser(who, async (c) => {
    await c.query("delete from nutrition_entry where client_id = $1 and day = $2", [who.clientId, today]);
    if ([v.proteinG, v.carbsG, v.fatG].some((n) => n != null)) {
      const kcal = (v.proteinG ?? 0) * 4 + (v.carbsG ?? 0) * 4 + (v.fatG ?? 0) * 9;
      await c.query("insert into nutrition_entry (id, client_id, day, kind, protein_g, carbs_g, fat_g, kcal) values (gen_random_uuid(), $1, $2, 'total', $3, $4, $5, $6)",
        [who.clientId, today, v.proteinG, v.carbsG, v.fatG, kcal]);
    } else {
      await c.query("delete from nutrition_log where client_id = $1 and day = $2", [who.clientId, today]);
    }
    return { ok: true };
  });
}

export interface FoodDay { today: string; entries: FoodEntry[] }

export const ENTRY_COLS = `id, kind, protein_g "proteinG", carbs_g "carbsG", fat_g "fatG", kcal, to_char(created_at at time zone 'Europe/London', 'HH24:MI') "at",
  food_name "name", amount, amount_unit "unit", source_ref "code", source`;

/** Today's entries, oldest first. A day copied in before entries existed shows as one total. */
export async function foodDay(who: ClientWho): Promise<FoodDay> {
  const today = londonDate();
  return asUser(who, async (c) => {
    const entries = await all<FoodEntry>(c, `select ${ENTRY_COLS} from nutrition_entry where day = $1 order by created_at, id`, [today]);
    if (entries.length === 0) {
      const old = await one<{ protein_g: number | null; carbs_g: number | null; fat_g: number | null }>(c, "select protein_g, carbs_g, fat_g from nutrition_log where day = $1 and source <> 'entries'", [today]);
      if (old && [old.protein_g, old.carbs_g, old.fat_g].some((n) => n != null)) {
        const kcal = (old.protein_g ?? 0) * 4 + (old.carbs_g ?? 0) * 4 + (old.fat_g ?? 0) * 9;
        entries.push({ id: "legacy", kind: "total", proteinG: old.protein_g, carbsG: old.carbs_g, fatG: old.fat_g, kcal, at: "" });
      }
    }
    return { today, entries };
  });
}

/**
 * Add one entry to today. Calories for macros are worked out here (4/4/9), never taken from the phone.
 * `id` is made on the phone, so a retried add (a lost reply, a double tap) gives back the entry it
 * already made instead of adding a second one.
 */
export async function addFoodEntry(who: ClientWho, v: { id?: string | null; kind: "macros" | "kcal"; proteinG?: number | null; carbsG?: number | null; fatG?: number | null; kcal?: number | null },
  /** set only on the server (food-scan.ts, food-search.ts): the food the numbers came from */
  sourced?: SourcedFood): Promise<{ ok: true; entry: FoodEntry } | { ok: false; error: string }> {
  const kind = v?.kind === "kcal" ? "kcal" : "macros";
  const problem = entryProblems({ ...v, kind });
  if (problem) return { ok: false, error: problem };
  if (v.id != null && !isUuid(v.id)) return { ok: false, error: "That didn't go through. Try again." };
  const e = toEntry({ ...v, kind });
  const today = londonDate();
  return asUser(who, async (c) => {
    const row = await insertFoodEntry(c, who, today, e, v.id ?? null, sourced);
    // the id is someone else's (their own retry is caught in there): refuse it rather than guess
    if (!row) return { ok: false as const, error: "That didn't go through. Try again." };
    return { ok: true as const, entry: row };
  });
}

/** A food the numbers came from: Open Food Facts by barcode, or UK CoFID by food code. Server side only. */
export interface SourcedFood { name: string; amount: number; unit: "g" | "ml"; source: "off" | "cofid"; ref: string }

/**
 * One entry into a day, inside the caller's transaction. Takes the day's food lock, gives back the
 * entry already made with this id (a retry), and turns a day total copied in before entries existed
 * into the first entry. Null if the id belongs to someone else.
 */
export async function insertFoodEntry(c: Tx, who: ClientWho, day: string, e: ReturnType<typeof toEntry>, id: string | null, sourced?: SourcedFood): Promise<FoodEntry | null> {
  // one add at a time per client and day (the same lock the day-total trigger takes)
  await c.query("select pg_advisory_xact_lock(hashtext('rdh.food'), hashtext($1::uuid::text || $2::date::text))", [who.clientId, day]);
  if (id) {
    const had = await one<FoodEntry>(c, `select ${ENTRY_COLS} from nutrition_entry where id = $1 and client_id = $2`, [id, who.clientId]);
    if (had) return had;
  }
  // a day total copied in before entries existed becomes the first entry, so it isn't lost
  await c.query(`insert into nutrition_entry (id, client_id, day, kind, protein_g, carbs_g, fat_g, kcal)
    select gen_random_uuid(), l.client_id, l.day, 'total', l.protein_g, l.carbs_g, l.fat_g, coalesce(l.protein_g,0)*4 + coalesce(l.carbs_g,0)*4 + coalesce(l.fat_g,0)*9
      from nutrition_log l where l.client_id = $1 and l.day = $2 and l.source <> 'entries'
       and (l.protein_g is not null or l.carbs_g is not null or l.fat_g is not null)
       and not exists (select 1 from nutrition_entry x where x.client_id = $1 and x.day = $2)`, [who.clientId, day]);
  return one<FoodEntry>(c, `insert into nutrition_entry (id, client_id, day, kind, protein_g, carbs_g, fat_g, kcal, food_name, amount, amount_unit, source, source_ref)
    values (coalesce($8::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6, $7, $9, $10, $11, $12, $13) on conflict (id) do nothing returning ${ENTRY_COLS}`,
    [who.clientId, day, e.kind as EntryKind, e.proteinG, e.carbsG, e.fatG, e.kcal, id,
      sourced?.name ?? null, sourced?.amount ?? null, sourced?.unit ?? null, sourced?.source ?? null, sourced?.ref ?? null]);
}

/**
 * The foods they've scanned or picked in the last 30 days, one per food, newest first: the chips at
 * the top of Add food. Their own rows only (RLS, and the client id). Name and amount only; tapping one
 * sends the source, ref and amount back, and the server works the numbers out again.
 */
export async function recentScans(who: ClientWho): Promise<RecentFood[]> {
  const today = londonDate();
  return asUser(who, async (c) => recentFoods(await all<RecentRow>(c, `
    select source, source_ref code, food_name "name", amount, amount_unit unit, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') "at"
      from nutrition_entry where client_id = $1 and source is not null and day > $2::date - ${RECENT_DAYS}
     order by created_at desc limit 200`, [who.clientId, today])));
}

/** Undo: take an entry off today. Only today's, and only their own (RLS). */
export async function removeFoodEntry(who: ClientWho, id: string): Promise<{ ok: boolean; error?: string }> {
  const today = londonDate();
  if (id === "legacy") return logFood(who, { proteinG: null, carbsG: null, fatG: null });
  if (!isUuid(id)) return { ok: false, error: "That entry's gone." };
  return asUser(who, async (c) => {
    const r = await c.query("delete from nutrition_entry where id = $1 and client_id = $2 and day = $3", [id, who.clientId, today]);
    return r.rowCount ? { ok: true } : { ok: false, error: "That entry's gone." };
  });
}

/** Today so far, for Rhys's view of a client's targets. */
export async function foodSoFar(who: Who, clientId: string, day = londonDate()) {
  return asUser(who, async (c) => {
    const entries = await all<FoodEntry>(c, `select ${ENTRY_COLS} from nutrition_entry where client_id = $1 and day = $2`, [clientId, day]);
    if (entries.length) return { entries: entries.length, ...eatenFrom(entries) };
    const l = await one<{ p: number | null; c: number | null; f: number | null }>(c, "select protein_g p, carbs_g c, fat_g f from nutrition_log where client_id = $1 and day = $2", [clientId, day]);
    if (!l) return null;
    return { entries: 0, proteinG: l.p ?? 0, carbsG: l.c ?? 0, fatG: l.f ?? 0, kcal: (l.p ?? 0) * 4 + (l.c ?? 0) * 4 + (l.f ?? 0) * 9 };
  });
}

export async function foodWeek(who: ClientWho, today = londonDate()) {
  return asUser(who, (c) => all<{ day: string; complete: boolean; trained: boolean; proteinG: number | null; carbsG: number | null; fatG: number | null; kcal: number }>(c,
    `select to_char(n.day, 'YYYY-MM-DD') "day", protein_g "proteinG", carbs_g "carbsG", fat_g "fatG",
            coalesce(kcal, coalesce(protein_g,0)*4 + coalesce(carbs_g,0)*4 + coalesce(fat_g,0)*9) kcal,
            exists(select 1 from food_day_done d where d.client_id=n.client_id and d.day=n.day)
              and not exists(select 1 from nutrition_entry e where e.client_id=n.client_id and e.day=n.day
                and (e.protein_g is null or e.carbs_g is null or e.fat_g is null)) as complete,
            exists(select 1 from workout_session w where w.client_id=n.client_id and w.status='finished'
              and (w.started_at at time zone 'Europe/London')::date=n.day) as trained
       from nutrition_log n where n.day between $1::date - 6 and $1::date order by n.day`, [today]));
}

/* ------------------------------ the workout screen ------------------------------ */

export interface WorkoutData {
  workout: { id: string; version: number; title: string; subtitle: string; estMinutes: number; exercises: ExercisePlan[] };
  library: Record<string, LiveExercise>;
  history: LoggedSet[];
  altHistory: Record<string, { date: string; sets: PrevSet[] }>;
  swapRules: Record<string, SwapRule>;
  timeFit: { allowed: FitMethod[]; minMinutes: number };
  notes: Record<string, string>;
}

export async function getWorkoutData(who: ClientWho, templateId: string): Promise<WorkoutData | null> {
  if (!isUuid(templateId)) return null;
  return asUser(who, async (c) => {
    const t = await one<{ id: string; title: string; subtitle: string | null; version: number; programme_version_id: string }>(c, `
      select t.id, t.title, t.subtitle, v.version, v.id programme_version_id from workout_template t join programme_version v on v.id = t.programme_version_id
       where t.id = $1 and v.status in ('published', 'superseded')`, [templateId]);
    if (!t) return null;
    const lib = await listExercises(who, c);
    const library = Object.fromEntries(lib.map((e) => [e.id, e]));
    // the version this workout belongs to: a session started before Rhys published a change carries on as it was
    const p = (await one<{ name: string; time_fit: WorkoutData["timeFit"] }>(c, "select p.name, p.time_fit from programme p join programme_version v on v.programme_id = p.id where v.id = $1", [t.programme_version_id]))!;
    const body = await readVersion(c, t.programme_version_id, p.name, p.time_fit);
    const pos = (await one<{ position: number }>(c, "select position from workout_template where id = $1", [templateId]))!.position;
    const w = body.workouts[pos];
    if (!w) return null;

    // completed sets on any exercise this client has done, newest first (for last time, records and swaps)
    const rows = await all<{ exercise_id: string; session_id: string; started: string; type: string; load_kg: string | null; reps: number | null; rir: string | null; completed_at: string; position: number }>(c, `
      select l.exercise_id, l.session_id, to_char(s.started_at, 'YYYY-MM-DD') started, l.type::text type, l.load_kg::text, l.reps, l.rir::text,
             to_char(l.completed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') completed_at, l.position
        from logged_set l join workout_session s on s.id = l.session_id
       where s.client_id = $1 and s.status = 'finished' and l.completed_at is not null and l.load_kg is not null and l.reps is not null
       order by s.started_at desc, l.position limit 5000`, [who.clientId]);
    const history: LoggedSet[] = rows.map((r, i) => ({ id: `h${i}`, exerciseId: r.exercise_id, setIndex: r.position, type: fromDbSetType(r.type), loadKg: Number(r.load_kg), reps: r.reps, rir: r.rir != null ? Number(r.rir) : null, completedAt: r.completed_at }));
    const lastSession = new Map<string, { date: string; sets: PrevSet[]; all: PrevSet[] }>();
    for (const r of rows) {
      const cur = lastSession.get(r.exercise_id);
      if (cur && cur.date !== r.started) continue;
      const set = { loadKg: Number(r.load_kg), reps: r.reps!, ...(r.rir != null ? { rir: Number(r.rir) } : {}) };
      if (!cur) lastSession.set(r.exercise_id, { date: r.started, sets: r.type === "warmup" ? [] : [set], all: [set] });
      else { cur.all.push(set); if (r.type !== "warmup") cur.sets.push(set); }
    }
    // only the most recent session per exercise (rows are newest first; later sessions on the same date are kept together)
    const exercises: ExercisePlan[] = w.exercises.filter((e, i, all) => library[e.exerciseId] && all.findIndex((x) => x.exerciseId === e.exerciseId) === i).map((e) => {
      const last = lastSession.get(e.exerciseId);
      return {
        ref: library[e.exerciseId]!,
        ...(e.supersetGroup ? { supersetGroup: e.supersetGroup } : {}),
        sets: e.sets as SetPrescription[],
        last: last ? e.sets.map((_, i) => last.all[i]).filter((x): x is PrevSet => !!x) : [],
        lastDate: last?.date ?? "",
        ...(e.note ? { note: e.note } : {}),
      };
    });
    const altHistory = Object.fromEntries([...lastSession.entries()].map(([id, v]) => [id, { date: v.date, sets: v.sets }]));
    const swaps = await all<{ exercise_id: string; alternative_id: string }>(c, "select exercise_id, alternative_id from exercise_swap order by exercise_id, position");
    const settings = await all<{ exercise_id: string; suggest_matches: boolean }>(c, "select exercise_id, suggest_matches from exercise_swap_setting");
    const swapRules: Record<string, SwapRule> = {};
    for (const s of swaps) (swapRules[s.exercise_id] ??= { picks: [], matches: true }).picks.push(s.alternative_id);
    for (const s of settings) (swapRules[s.exercise_id] ??= { picks: [], matches: true }).matches = s.suggest_matches;
    const notes = Object.fromEntries((await all<{ exercise_id: string; body: string }>(c, "select exercise_id, body from client_exercise_note")).map((r) => [r.exercise_id, r.body]));
    return {
      workout: { id: t.id, version: t.version, title: t.title, subtitle: t.subtitle ?? "", estMinutes: 0, exercises },
      library, history, altHistory, swapRules, timeFit: body.timeFit, notes,
    };
  });
}

/* ------------------------------ sync from the phone ------------------------------ */

export interface SyncSession {
  id: string; workoutId: string; prescriptionVersion: number; title: string; status: "active" | "finished" | "discarded";
  startedAt: string; finishedAt: string | null; sets: LoggedSet[]; notes: string; plan?: unknown; rev: number;
}
export type SyncOp = { opId: string; kind: string; sessionId: string; payload: unknown };
export class SyncRefused extends Error {}

const num = (v: unknown, lo: number, hi: number): number | null => {
  if (v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new SyncRefused("value out of range");
  return n;
};
const iso = (v: unknown): string | null => {
  if (v == null) return null;
  if (typeof v !== "string" || Number.isNaN(Date.parse(v))) throw new SyncRefused("bad date");
  const t = Date.parse(v);
  if (t > Date.now() + 36 * 3600_000 || t < Date.now() - 400 * 86_400_000) throw new SyncRefused("date out of range");
  return new Date(t).toISOString();
};
/** JSON that fits, or nothing: cutting a JSON string short makes it unreadable. */
const capJson = (v: unknown, max: number): string | null => { const j = JSON.stringify(v); return j.length <= max ? j : null; };
const SET_TYPES: SetType[] = ["warmup", "top", "backoff", "straight", "drop", "restpause", "cluster", "amrap"];

/** Applies one op from the phone's outbox. Safe to repeat: an op id is processed once. */
export async function applyOp(who: ClientWho, op: SyncOp, session?: SyncSession, onFinished?: (id:string)=>void): Promise<"applied" | "duplicate"> {
  if (!isUuid(op.opId)) throw new SyncRefused("bad op id");
  let finished: { id: string; workout: string | null; day: string } | null = null;
  let checkedIn: { id: string; dueOn: string; answers: unknown } | null = null;
  const result = await asUser(who, async (c): Promise<"applied" | "duplicate"> => {
    const seen = await c.query("insert into processed_op (op_id, client_id, kind) values ($1,$2,$3) on conflict do nothing", [op.opId, who.clientId, String(op.kind).slice(0, 30)]);
    if (seen.rowCount === 0) {
      // already processed, unless it belongs to someone else (RLS hides it and the insert still conflicts)
      return "duplicate";
    }
    if (op.kind.startsWith("session.") || op.kind.startsWith("set.")) {
      if (!session) throw new SyncRefused("session snapshot missing");
      if (await saveSession(c, who, session)) {
        // the workout's name comes from Rhys's programme, not the phone, and the day is when it was finished (a session synced late keeps its own date)
        finished = await one<{ id: string; workout: string | null; day: string }>(c, `
          select s.id, t.title workout, to_char((s.finished_at at time zone 'Europe/London')::date, 'YYYY-MM-DD') "day"
            from workout_session s left join workout_template t on t.id = s.workout_template_id where s.id = $1 and s.finished_at is not null`, [session.id]);
      }
    } else if (op.kind === "note.upsert") {
      const p = op.payload as { exerciseId?: unknown; text?: unknown };
      if (!isUuid(p.exerciseId) || typeof p.text !== "string" || p.text.length > 500) throw new SyncRefused("bad note");
      if (!(await one(c, "select 1 from exercise where id = $1", [p.exerciseId]))) throw new SyncRefused("unknown exercise");
      if (p.text.trim()) await c.query("insert into client_exercise_note (client_id, exercise_id, body) values ($1,$2,$3) on conflict (client_id, exercise_id) do update set body = excluded.body, updated_at = now()", [who.clientId, p.exerciseId, p.text.trim()]);
      else await c.query("delete from client_exercise_note where client_id = $1 and exercise_id = $2", [who.clientId, p.exerciseId]);
    } else if (op.kind === "checkin.submit") {
      await saveCheckin(c, who, op.payload);
      checkedIn = await one<{ id: string; dueOn: string; answers: unknown }>(c, "select id, answers, to_char(due_on, 'YYYY-MM-DD') \"dueOn\" from checkin where id = $1 and client_id = $2 and status = 'submitted'", [(op.payload as { id: string }).id, who.clientId]);
    } else {
      throw new SyncRefused(`unknown op ${String(op.kind).slice(0, 30)}`);
    }
    return "applied";
  });
  // once it's saved: Rhys hears, once per session or check-in (by its id). A failed note never fails the sync.
  const f = finished as { id: string; workout: string | null; day: string } | null;
  if (f) {
    onFinished?.(f.id);
    await noteActivity(who, { kind: "session_done", workout: f.workout, day: f.day }, f.id).catch((e) => console.error("session note failed", (e as Error).message));
  }
  const k = checkedIn as { id: string; dueOn: string; answers: Record<string, unknown> } | null;
  if (k) {
    await noteActivity(who, { kind: "checkin", dueOn: k.dueOn }, k.id).catch(() => console.error("check-in notification failed"));
    if (needsRhys(Object.values(k.answers ?? {}).map((v) => (typeof v === "string" ? v : null)))) await noteActivity(who, { kind: "flag_checkin" }, k.id).catch(() => console.error("check-in note failed"));
  }
  return result;
}

/** Saves the phone's snapshot. True when this save is the one that finished the session. */
async function saveSession(c: Tx, who: ClientWho, s: SyncSession): Promise<boolean> {
  if (!isUuid(s.id) || !isUuid(s.workoutId)) throw new SyncRefused("bad session");
  if (!Array.isArray(s.sets) || s.sets.length > 200) throw new SyncRefused("too many sets");
  const t = await one<{ programme_version_id: string }>(c, "select programme_version_id from workout_template where id = $1", [s.workoutId]);
  if (!t) throw new SyncRefused("unknown workout");
  const exIds = [...new Set(s.sets.flatMap((x) => [x.exerciseId, x.performedExerciseId].filter(Boolean) as string[]))];
  if (exIds.some((x) => !isUuid(x))) throw new SyncRefused("bad exercise");
  const known = (await all<{ id: string }>(c, "select id from exercise where id = any($1::uuid[])", [exIds])).length;
  if (known !== exIds.length) throw new SyncRefused("unknown exercise");
  const status = s.status === "finished" ? "finished" : s.status === "discarded" ? "abandoned" : "active";
  const rev = Math.trunc(num(s.rev, 0, 1e7) ?? 0);
  const before = await one<{ status: string }>(c, "select status::text status from workout_session where id = $1", [s.id]);
  const res = await c.query(`
    insert into workout_session (id, client_id, workout_template_id, programme_version_id, title_snapshot, status, started_at, finished_at, client_notes, adapted_plan, device_rev)
    values ($1,$2,$3,$4,$5,$6::session_status,$7,$8,$9,$10,$11)
    on conflict (id) do update set status = excluded.status, finished_at = excluded.finished_at, client_notes = excluded.client_notes,
      adapted_plan = excluded.adapted_plan, device_rev = excluded.device_rev
      where workout_session.device_rev <= excluded.device_rev and workout_session.client_id = excluded.client_id`,
    [s.id, who.clientId, s.workoutId, t.programme_version_id, String(s.title ?? "").slice(0, 80) || "Workout", status, iso(s.startedAt), iso(s.finishedAt),
      String(s.notes ?? "").slice(0, 2000) || null, s.plan ? capJson(s.plan, 50_000) : null, rev]);
  if (res.rowCount === 0) {
    const mine = await one(c, "select 1 from workout_session where id = $1", [s.id]);
    if (!mine) throw new SyncRefused("not your session");
    return false; // an older snapshot than the one we have: nothing to do
  }
  // every set in one statement: a snapshot can hold dozens, and a round trip each was the slow part
  const rows = new Map<string, Record<string, unknown>>();
  for (const [i, x] of s.sets.entries()) {
    if (typeof x.id !== "string" || x.id.length > 80 || !SET_TYPES.includes(x.type)) throw new SyncRefused("bad set");
    const performed = x.performedExerciseId && x.performedExerciseId !== x.exerciseId ? x.performedExerciseId : null;
    rows.set(x.id, {
      id: uuidFrom(`${s.id}:${x.id}`), exercise_id: performed ?? x.exerciseId, prescription_snapshot: x.prescription ? capJson(x.prescription, 2000) : null,
      position: i, type: toDbSetType(x.type), load_kg: num(x.loadKg, -500, 1000), reps: x.reps == null ? null : Math.trunc(num(x.reps, 0, 500)!),
      rir: num(x.rir, 0, 10), rpe: num(x.rpe, 0, 10), completed_at: iso(x.completedAt), substituted_from: performed ? x.exerciseId : null, device_key: x.id,
    });
  }
  const keys = [...rows.keys()];
  if (rows.size) {
    await c.query(`
      insert into logged_set (id, session_id, client_id, exercise_id, prescription_snapshot, position, type, load_kg, reps, rir, rpe, completed_at, substituted_from, device_key, updated_at)
      select r.id, $2, $3, r.exercise_id, r.prescription_snapshot::jsonb, r.position, r.type::set_type, r.load_kg, r.reps, r.rir, r.rpe, r.completed_at, r.substituted_from, r.device_key, now()
        from jsonb_to_recordset($1::jsonb) as r(id uuid, exercise_id uuid, prescription_snapshot text, position int, type text, load_kg numeric, reps int, rir numeric, rpe numeric,
                                               completed_at timestamptz, substituted_from uuid, device_key text)
      on conflict (id) do update set exercise_id = excluded.exercise_id, load_kg = excluded.load_kg, reps = excluded.reps, rir = excluded.rir, rpe = excluded.rpe,
        completed_at = excluded.completed_at, substituted_from = excluded.substituted_from, type = excluded.type, position = excluded.position, updated_at = now()`,
      [JSON.stringify([...rows.values()]), s.id, who.clientId]);
  }
  await c.query("delete from logged_set where session_id = $1 and not (device_key = any($2::text[]))", [s.id, keys]);
  return status === "finished" && before?.status !== "finished";
}

async function saveCheckin(c: Tx, who: ClientWho, payload: unknown) {
  const p = payload as { id?: unknown; formId?: unknown; dueOn?: unknown; answers?: unknown; media?: unknown; asked?: unknown };
  if (!isUuid(p.id) || !isUuid(p.formId) || typeof p.dueOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(p.dueOn)) throw new SyncRefused("bad check-in");
  const answers = p.answers && typeof p.answers === "object" ? (p.answers as Record<string, unknown>) : {};
  const entries = Object.entries(answers);
  if (entries.length > 80) throw new SyncRefused("too many answers");
  for (const [k, v] of entries) {
    if (k.length > 60) throw new SyncRefused("bad answer key");
    if (!(v == null || typeof v === "number" || (typeof v === "string" && v.length <= 4000))) throw new SyncRefused("bad answer");
  }
  const media = Array.isArray(p.media) ? (p.media as { id?: unknown; slot?: unknown; caption?: unknown }[]) : [];
  if (media.length > 12 || media.some((m) => !isUuid(m.id))) throw new SyncRefused("bad photos");
  const tpl = await one<{ body: CheckinTemplate }>(c, "select body from checkin_template_version where id = $1 and status <> 'draft' and on_tier(tier_id)", [p.formId]);
  if (!tpl) throw new SyncRefused("that check-in isn't on your plan");
  // only this week's (or the last one, just after it was due): never a made-up week
  if (!checkinDueDates(londonDate(), tpl.body.dueDay).includes(p.dueOn)) throw new SyncRefused("That check-in's for a different week.");
  // the client's own form: the tier's questions less any Rhys took away, plus any just for them,
  // as the phone showed it. Only answers to those questions are kept, and the tweak goes with it.
  const asked = Array.isArray(p.asked) && p.asked.length <= 80 && p.asked.every((x) => typeof x === "string" && x.length <= 60) ? (p.asked as string[]) : null;
  const { merged, snapshot } = snapshotFor(tpl.body, await readTweak(c, who.clientId, "checkin"), asked);
  const kept = cleanAnswers(merged, answers);
  const ins = await c.query(`insert into checkin (id, client_id, template_version_id, due_on, submitted_at, answers, status, tweak) values ($1,$2,$3,$4,now(),$5,'submitted',$6) on conflict do nothing`,
    [p.id, who.clientId, p.formId, p.dueOn, JSON.stringify(kept), JSON.stringify(snapshot)]).catch((e: { code?: string }) => {
      // Postgres's own check on the week (checkin_guard): refused for good, so the phone stops sending it
      if (e.code === "23514") throw new SyncRefused("That check-in's for a different week.");
      throw e;
    });
  if (ins.rowCount === 0) {
    const same = await one(c, "select 1 from checkin where id = $1", [p.id]);
    if (!same) throw new SyncRefused("You've already sent a check-in for this week from another phone.");
  }
  for (const m of media) {
    await c.query("update media set checkin_id = $2, pose = coalesce($3, pose), caption = $4 where id = $1 and owner_client_id = $5",
      [m.id, p.id, typeof m.slot === "string" ? m.slot.slice(0, 20) : null, typeof m.caption === "string" && m.caption.trim() ? m.caption.trim().slice(0, 140) : null, who.clientId]);
  }
}

/* ------------------------------ check-in ------------------------------ */

export async function getCheckinContext(who: ClientWho) {
  const today = londonDate();
  return asUser(who, async (c) => {
    const tier = await myPlan(c, who.clientId);
    if (!tier.checkin) return null;
    // Rhys's questions for their tier, less any taken away for them, plus any just for them
    const plan = { checkin: { ...tier.checkin, body: mergeForm(tier.checkin.body, await readTweak(c, who.clientId, "checkin")) } };
    const dueOn = addDays(mondayOf(today), plan.checkin.body.dueDay - 1);
    const sent = await one<{ id: string }>(c, "select id from checkin where status = 'submitted' and due_on = $1", [dueOn]);
    // numbers the app already knows, so they only have to check them
    const w = await one<{ avg: string | null }>(c, "select round(avg(weight_kg), 1)::text avg from body_metric where day > $1::date - 7 and weight_kg is not null", [today]);
    const st = await one<{ avg: string | null }>(c, "select round(avg(steps))::text avg from body_metric where day > $1::date - 7 and steps is not null", [today]);
    return { plan: plan.checkin, dueOn, sent: !!sent, prefill: { weight_avg: w?.avg ? Number(w.avg) : null, steps_avg: st?.avg ? Number(st.avg) : null } };
  });
}

export async function myCheckins(who: ClientWho) {
  return asUser(who, async (c) => {
    const rows = await all<{ id: string; dueOn: string; reply: string | null; repliedOn: string | null; extras: ReplyExtras | null }>(c,
      "select id, to_char(due_on, 'YYYY-MM-DD') \"dueOn\", coach_reply reply, to_char(reviewed_at, 'YYYY-MM-DD') \"repliedOn\", reply_extras extras from checkin where status = 'submitted' order by due_on desc limit 12");
    const f = await focusesIn(c, rows.map((r) => r.id));
    return rows.map((r) => ({ ...r, focus: f[r.id] ?? null }));
  });
}

/* ------------------------------ progress ------------------------------ */

export async function myProgress(who: ClientWho) {
  return asUser(who, async (c) => {
    const started = await one<{ started_on: string | null; sessions: number }>(c, "select to_char(started_on, 'YYYY-MM-DD') started_on, (select count(*)::int from workout_session where status = 'finished') sessions from client where id = $1", [who.clientId]);
    // best set (by estimated 1RM, reps <= 12) in the first two weeks vs the last four, per exercise done in both
    const lifts = await all<{ name: string; first_load: string; first_reps: number; first_date: string; now_load: string; now_reps: number }>(c, `
      with s as (
        select l.exercise_id, l.load_kg, l.reps, s.started_at, l.load_kg * (1 + l.reps / 30.0) e1rm
          from logged_set l join workout_session s on s.id = l.session_id
         where s.status = 'finished' and l.completed_at is not null and l.reps between 1 and 12 and l.load_kg > 0 and l.type not in ('warmup', 'restpause', 'cluster')
      ), firsts as (select exercise_id, min(started_at) t0 from s group by exercise_id),
      early as (select distinct on (s.exercise_id) s.exercise_id, s.load_kg, s.reps, s.started_at from s join firsts f using (exercise_id)
                 where s.started_at < f.t0 + interval '14 days' order by s.exercise_id, s.e1rm desc),
      late as (select distinct on (exercise_id) exercise_id, load_kg, reps from s where started_at > now() - interval '28 days' order by exercise_id, e1rm desc)
      select e.name, early.load_kg::text first_load, early.reps first_reps, to_char(early.started_at, 'YYYY-MM-DD') first_date, late.load_kg::text now_load, late.reps now_reps
        from early join late using (exercise_id) join exercise e on e.id = early.exercise_id
       where early.started_at < now() - interval '21 days'
       order by (late.load_kg * (1 + late.reps / 30.0)) / nullif(early.load_kg * (1 + early.reps / 30.0), 0) desc nulls last limit 8`);
    return {
      startedOn: started?.started_on ?? null,
      sessions: started?.sessions ?? 0,
      lifts: lifts.map((l) => ({ name: l.name, first: { loadKg: Number(l.first_load), reps: l.first_reps, date: l.first_date }, now: { loadKg: Number(l.now_load), reps: l.now_reps } })),
    };
  });
}

export const workoutsFor = (who: ClientWho) => asUser(who, myWorkouts);
export async function recentSessions(who: ClientWho, limit = 10) {
  return asUser(who, (c) => all<{ id: string; title: string; date: string; status: string; sets: number; templateId: string | null }>(c, `
    select s.id, s.title_snapshot title, s.workout_template_id "templateId", to_char(s.started_at at time zone 'Europe/London', 'YYYY-MM-DD') date, s.status::text status,
           (select count(*)::int from logged_set l where l.session_id = s.id and l.completed_at is not null) sets
      from workout_session s order by s.started_at desc limit $1`, [limit]));
}
