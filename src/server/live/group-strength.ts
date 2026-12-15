import "server-only";
import { all, asUser, one, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";
import { addDay } from "@/domain/coaching/group-nudges";
import { liftsProblem, rankBoard, resultProblem, testWindow, improvementPct, type Formula, type Ranked, type TestWindow } from "@/domain/coaching/strength-test";
import { signalsFor, sortNeedsRhys, weekStates, type MemberOverview, type WeekState } from "@/domain/coaching/group-overview";

/**
 * Shred 8 for a member (their strength test, tracker choice, leaderboard opt-in and eight-week view) and
 * for Rhys (the whole group at a glance). Members read only their own rows through RLS; the
 * leaderboard comes from group_strength_rows(), which hands back percentages and nothing else.
 */

export type ClientWho = Who & { clientId: string };
type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const gone = { ok: false as const, error: "That group's gone." };
const toDb = (e: unknown) => {
  const m = e instanceof Error ? e.message : "";
  return /check_violation|violates check|your lifts are picked|first test|re-test|you picked how|isn't one of your/.test(m) || (e as { code?: string })?.code === "23514";
};

export interface Result { id: string; weightKg: number; reps: number; e1rm: number; testedOn: string }
export interface Lift { id: string; slot: number; name: string; start: Result | null; end: Result | null }
export interface MyTest {
  groupId: string; groupName: string; startsOn: string; endsOn: string; formula: Formula; window: TestWindow;
  lifts: Lift[]; board: Ranked[]; tracker: "app" | "mfp" | null; named: boolean;
}

const RES = `to_char(r.tested_on, 'YYYY-MM-DD') "testedOn", r.id, r.weight_kg::float8 "weightKg", r.reps::int reps, r.e1rm_kg::float8 e1rm`;

export async function loadMyTest(who: ClientWho, groupId: string, today = londonDate()): Promise<MyTest | null> {
  if (who.role !== "client" || !isUuid(groupId)) return null;
  return asUser(who, async (c) => {
    const g = await one<{ name: string; startsOn: string; endsOn: string; formula: Formula }>(c, `
      select g.name, to_char(p.starts_on, 'YYYY-MM-DD') "startsOn", to_char(p.ends_on, 'YYYY-MM-DD') "endsOn", p.e1rm_formula formula
      from coach_group g join group_programme p on p.group_id = g.id where g.id = $1`, [groupId]);
    if (!g) return null;
    const lifts = await all<{ id: string; slot: number; name: string }>(c, "select id, slot::int slot, name from strength_lift where group_id = $1 and client_id = $2 order by slot", [groupId, who.clientId]);
    const res = await all<Result & { liftId: string; phase: string }>(c, `select r.lift_id "liftId", r.phase, ${RES} from strength_result r where r.group_id = $1 and r.client_id = $2`, [groupId, who.clientId]);
    const rows = await all<{ who: number; pct: string; display_name: string | null; is_me: boolean }>(c, "select who, pct::text, display_name, is_me from group_strength_rows($1)", [groupId]);
    const pref = await one<{ tracker: "app" | "mfp" | null; named: boolean }>(c, `select tracker, leaderboard_named named from group_member_pref where group_id = $1 and client_id = $2`, [groupId, who.clientId]);
    const pick = (lid: string, ph: string): Result | null => { const r = res.find((x) => x.liftId === lid && x.phase === ph); return r ? { id: r.id, weightKg: r.weightKg, reps: r.reps, e1rm: r.e1rm, testedOn: r.testedOn } : null; };
    return {
      groupId, groupName: g.name, startsOn: g.startsOn, endsOn: g.endsOn, formula: g.formula, window: testWindow(g.startsOn, g.endsOn, today),
      lifts: lifts.map((l) => ({ ...l, start: pick(l.id, "start"), end: pick(l.id, "end") })),
      board: rankBoard(rows.map((r) => ({ who: r.who, pct: Number(r.pct), name: r.display_name, isMe: r.is_me }))),
      tracker: pref?.tracker ?? null, named: pref?.named ?? false,
    };
  });
}

/** Week 1 only: set the 2 or 3 lifts. Keeps a lift (and its result) if its name's still there, drops the rest. */
export async function saveLifts(who: ClientWho, groupId: string, names: string[], today = londonDate()): Promise<R> {
  if (who.role !== "client" || !isUuid(groupId)) return gone;
  const clean = (Array.isArray(names) ? names : []).map((n) => String(n ?? "").trim().replace(/\s+/g, " "));
  const problem = liftsProblem(clean);
  if (problem) return { ok: false, error: problem };
  return asUser(who, async (c) => {
    const g = await one<{ s: string; e: string }>(c, "select to_char(starts_on,'YYYY-MM-DD') s, to_char(ends_on,'YYYY-MM-DD') e from group_programme where group_id = $1", [groupId]);
    if (!g) return gone;
    if (testWindow(g.s, g.e, today) !== "week1") return { ok: false as const, error: "Your lifts are picked in week 1 and locked after, so the re-test measures the same ones." };
    try {
      const have = await all<{ id: string; slot: number; name: string }>(c, "select id, slot::int slot, name from strength_lift where group_id = $1 and client_id = $2", [groupId, who.clientId]);
      const keep = new Set(clean.map((n) => n.toLowerCase()));
      for (const l of have) if (!keep.has(l.name.trim().toLowerCase())) await c.query("delete from strength_lift where id = $1", [l.id]);
      const left = have.filter((l) => keep.has(l.name.trim().toLowerCase()));
      const used = new Set(left.map((l) => l.slot));
      const haveNames = new Set(left.map((l) => l.name.trim().toLowerCase()));
      for (const n of clean) {
        if (haveNames.has(n.toLowerCase())) continue;
        const slot = [1, 2, 3].find((x) => !used.has(x))!;
        used.add(slot);
        await c.query("insert into strength_lift (id, group_id, client_id, slot, name) values ($1,$2,$3,$4,$5)", [uuid(), groupId, who.clientId, slot, n]);
      }
      return { ok: true as const };
    } catch (e) {
      if (toDb(e)) return { ok: false as const, error: "Your lifts are picked in week 1 and locked after." };
      throw e;
    }
  });
}

/** Their heaviest set for a lift, as a first test (week 1) or a re-test (week 8). The estimate is worked out in Postgres. */
export async function logResult(who: ClientWho, groupId: string, liftId: string, weightKg: number, reps: number, today = londonDate()): Promise<R<{ e1rm: number }>> {
  if (who.role !== "client" || !isUuid(groupId) || !isUuid(liftId)) return gone;
  const problem = resultProblem(weightKg, reps);
  if (problem) return { ok: false, error: problem };
  return asUser(who, async (c) => {
    const g = await one<{ s: string; e: string }>(c, "select to_char(starts_on,'YYYY-MM-DD') s, to_char(ends_on,'YYYY-MM-DD') e from group_programme where group_id = $1", [groupId]);
    if (!g) return gone;
    const w = testWindow(g.s, g.e, today);
    const phase = w === "week1" ? "start" : w === "week8" ? "end" : null;
    if (!phase) return { ok: false as const, error: w === "before" ? "The first test opens when week 1 starts." : w === "between" ? "The next test is the re-test in week 8." : "The tests are finished." };
    try {
      const r = await one<{ e1rm: number }>(c, `
        insert into strength_result (id, group_id, client_id, lift_id, phase, weight_kg, reps, e1rm_kg, formula, tested_on)
        values ($1,$2,$3,$4,$5,$6,$7,0,'epley',current_date)
        on conflict (lift_id, phase) do update set weight_kg = excluded.weight_kg, reps = excluded.reps
        returning e1rm_kg::float8 e1rm`, [uuid(), groupId, who.clientId, liftId, phase, weightKg, reps]);
      return r ? { ok: true as const, e1rm: r.e1rm } : { ok: false as const, error: "That didn't save. Try again." };
    } catch (e) {
      if (toDb(e)) return { ok: false as const, error: "That isn't one of your lifts, or the test isn't open." };
      throw e;
    }
  });
}

/** How they track (picked once, then it stays) and whether they're named on the leaderboard (opt in, change any time). */
export async function setMyPrefs(who: ClientWho, groupId: string, prefs: { tracker?: "app" | "mfp"; named?: boolean }): Promise<R> {
  if (who.role !== "client" || !isUuid(groupId)) return gone;
  if (prefs.tracker !== undefined && prefs.tracker !== "app" && prefs.tracker !== "mfp") return { ok: false, error: "Pick this app or MyFitnessPal." };
  return asUser(who, async (c) => {
    if (!(await one(c, "select 1 x from coach_group where id = $1", [groupId]))) return gone;
    try {
      await c.query(`
        insert into group_member_pref (group_id, client_id, tracker, leaderboard_named) values ($1, $2, $3, coalesce($4, false))
        on conflict (group_id, client_id) do update set tracker = coalesce(group_member_pref.tracker, $3), leaderboard_named = coalesce($4, group_member_pref.leaderboard_named)`,
        [groupId, who.clientId, prefs.tracker ?? null, prefs.named ?? null]);
      return { ok: true as const };
    } catch (e) {
      if (toDb(e)) return { ok: false as const, error: "You picked how you track at the start, and it stays." };
      throw e;
    }
  });
}

/* ------------------------------ eight weeks, for the member ------------------------------ */

export interface WeekRow { n: number; from: string; checkin: WeekState; avgWeightKg: number | null; avgSteps: number | null }
export interface MyProgress { weeks: WeekRow[]; before: { avgWeightKg: number | null; avgSteps: number | null } | null; after: { avgWeightKg: number | null; avgSteps: number | null } | null }

export async function loadMyProgress(who: ClientWho, groupId: string, today = londonDate()): Promise<MyProgress | null> {
  if (who.role !== "client" || !isUuid(groupId)) return null;
  return asUser(who, async (c) => {
    const g = await one<{ s: string; e: string }>(c, "select to_char(starts_on,'YYYY-MM-DD') s, to_char(ends_on,'YYYY-MM-DD') e from group_programme where group_id = $1", [groupId]);
    if (!g) return null;
    const weeksN = Math.ceil((Date.parse(`${g.e}T00:00:00Z`) - Date.parse(`${g.s}T00:00:00Z`) + 86_400_000) / (7 * 86_400_000));
    const sent = await all<{ d: string }>(c, "select to_char(due_on,'YYYY-MM-DD') d from checkin where client_id = $1 and status = 'submitted' and due_on between $2::date and $3::date", [who.clientId, g.s, g.e]);
    const body = await all<{ d: string; w: number | null; s: number | null }>(c, "select to_char(day,'YYYY-MM-DD') d, weight_kg::float8 w, steps s from body_metric where client_id = $1 and day between $2::date and $3::date", [who.clientId, g.s, g.e]);
    const states = weekStates(g.s, weeksN, sent.map((x) => x.d), today);
    const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
    const weeks: WeekRow[] = states.map((checkin, i) => {
      const from = addDay(g.s, i * 7), to = addDay(from, 6);
      const rows = body.filter((b) => b.d >= from && b.d <= to);
      const steps = avg(rows.map((r) => r.s));
      return { n: i + 1, from, checkin, avgWeightKg: avg(rows.map((r) => r.w)), avgSteps: steps === null ? null : Math.round(steps) };
    });
    const first = weeks[0], last = weeks[weeks.length - 1];
    const done = testWindow(g.s, g.e, today) === "week8" || testWindow(g.s, g.e, today) === "over";
    return {
      weeks,
      before: first ? { avgWeightKg: first.avgWeightKg, avgSteps: first.avgSteps } : null,
      after: done && last ? { avgWeightKg: last.avgWeightKg, avgSteps: last.avgSteps } : null,
    };
  });
}

/* ------------------------------ the whole group, for Rhys ------------------------------ */

export interface OverviewRow extends MemberOverview { signals: string[] }
export interface Overview { groupName: string; startsOn: string; endsOn: string; window: TestWindow; today: string; rows: OverviewRow[]; checkedIn: number; waiting: number }

export async function loadOverview(coach: Who, groupId: string, today = londonDate()): Promise<Overview | null> {
  if (coach.role !== "coach" || !isUuid(groupId)) return null;
  return asUser(coach, async (c) => {
    const g = await one<{ name: string; s: string; e: string }>(c, `
      select g.name, to_char(p.starts_on,'YYYY-MM-DD') s, to_char(p.ends_on,'YYYY-MM-DD') e
      from coach_group g join group_programme p on p.group_id = g.id where g.id = $1 and g.coach_id = $2 and g.archived_at is null`, [groupId, coach.userId]);
    if (!g) return null;
    const win = testWindow(g.s, g.e, today);
    const weeksN = Math.ceil((Date.parse(`${g.e}T00:00:00Z`) - Date.parse(`${g.s}T00:00:00Z`) + 86_400_000) / (7 * 86_400_000));
    const members = await all<{ id: string; name: string; joined: boolean; paused: boolean; tracker: "app" | "mfp" | null }>(c, `
      select cl.id, coalesce(cl.full_name, cl.preferred_name) name, cl.user_id is not null joined, cl.status::text = 'paused' paused, pf.tracker
      from coach_group_member m join client cl on cl.id = m.client_id
      left join group_member_pref pf on pf.group_id = m.group_id and pf.client_id = cl.id
      where m.group_id = $1 and cl.status::text <> 'archived'`, [groupId]);
    const ids = members.map((m) => m.id);
    const sent = await all<{ cid: string; d: string }>(c, "select client_id cid, to_char(due_on,'YYYY-MM-DD') d from checkin where client_id = any($1::uuid[]) and status = 'submitted' and due_on between $2::date and $3::date", [ids, g.s, g.e]);
    const lastFood = await all<{ cid: string; d: string }>(c, "select client_id cid, to_char(max(day),'YYYY-MM-DD') d from nutrition_log where client_id = any($1::uuid[]) and day <= $2::date group by client_id", [ids, today]);
    const lifts = await all<{ cid: string; id: string }>(c, "select client_id cid, id from strength_lift where group_id = $1", [groupId]);
    const res = await all<{ cid: string; lift: string; phase: string; e: number }>(c, "select client_id cid, lift_id lift, phase, e1rm_kg::float8 e from strength_result where group_id = $1", [groupId]);
    const rows: OverviewRow[] = members.map((m) => {
      const ml = lifts.filter((l) => l.cid === m.id);
      const mr = res.filter((r) => r.cid === m.id);
      const starts = ml.filter((l) => mr.some((r) => r.lift === l.id && r.phase === "start"));
      const ends = ml.filter((l) => mr.some((r) => r.lift === l.id && r.phase === "end"));
      const pcts = ml.map((l) => { const s = mr.find((r) => r.lift === l.id && r.phase === "start"), e = mr.find((r) => r.lift === l.id && r.phase === "end"); return s && e ? improvementPct(s.e, e.e) : null; });
      const complete = ml.length >= 2 && pcts.every((p) => p !== null);
      const last = lastFood.find((x) => x.cid === m.id)?.d ?? null;
      const since = last ?? addDay(g.s, -1);
      const gap = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / 86_400_000) - 1;
      const o: MemberOverview = {
        id: m.id, name: m.name, joined: m.joined, paused: m.paused, tracker: m.tracker,
        weeks: weekStates(g.s, weeksN, sent.filter((x) => x.cid === m.id).map((x) => x.d), today),
        daysNotTracked: m.tracker === "app" && win !== "before" ? Math.max(0, gap) : null,
        lifts: ml.length, startTested: starts.length, endTested: ends.length,
        pct: complete ? Math.round((pcts as number[]).reduce((a, b) => a + b, 0) / pcts.length * 10) / 10 : null,
      };
      return { ...o, signals: signalsFor(o, win) };
    });
    const thisWeek = Math.min(weeksN, Math.max(1, Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${g.s}T00:00:00Z`)) / (7 * 86_400_000)) + 1));
    const joined = rows.filter((r) => r.joined && !r.paused);
    const checkedIn = win === "before" ? 0 : joined.filter((r) => r.weeks[thisWeek - 1] === "done").length;
    return { groupName: g.name, startsOn: g.s, endsOn: g.e, window: win, today, rows: sortNeedsRhys(rows), checkedIn, waiting: win === "before" ? 0 : joined.length - checkedIn };
  });
}
