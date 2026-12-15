import "server-only";
import { all, asUser, one, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { callProblem, programmeProblem, SHRED8, type CallInput, type ProgrammeInput } from "@/domain/coaching/group-programme";

/**
 * A group as a dated programme (Shred 8): its settings, its calls, and the cap on people. Coach-only
 * writes through RLS; a member reads their own group's rows and nothing else.
 */

export interface Programme extends ProgrammeInput { groupId: string }
export interface Call { id: string; day: string; atTime: string; title: string; zoomUrl: string }
type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const notRhys = { ok: false as const, error: "Only Rhys can do that." };
const gone = { ok: false as const, error: "That group's gone." };

const PROG_SQL = `select group_id "groupId", to_char(starts_on, 'YYYY-MM-DD') "startsOn", to_char(ends_on, 'YYYY-MM-DD') "endsOn",
  member_cap cap, whatsapp_url "whatsappUrl", eat_out_guide "eatOutGuide" from group_programme`;
const CALLS_SQL = `select id, to_char(day, 'YYYY-MM-DD') "day", to_char(at_time, 'HH24:MI') "atTime", title, zoom_url "zoomUrl" from group_call`;

export async function loadProgramme(who: Who, groupId: string): Promise<{ programme: Programme; calls: Call[] } | null> {
  if (!isUuid(groupId)) return null;
  return asUser(who, async (c) => {
    const programme = await one<Programme>(c, `${PROG_SQL} where group_id = $1`, [groupId]);
    if (!programme) return null;
    const calls = await all<Call>(c, `${CALLS_SQL} where group_id = $1 order by day, at_time, id`, [groupId]);
    return { programme, calls };
  });
}

async function mine(c: Parameters<Parameters<typeof asUser>[1]>[0], coach: Who, groupId: string) {
  return one(c, "select 1 x from coach_group where id = $1 and coach_id = $2 and archived_at is null", [groupId, coach.userId]);
}

export async function saveProgramme(coach: Who, groupId: string, p: ProgrammeInput): Promise<R> {
  if (coach.role !== "coach") return notRhys;
  if (!isUuid(groupId)) return gone;
  const v = { startsOn: p.startsOn, endsOn: p.endsOn, cap: Number(p.cap), whatsappUrl: String(p.whatsappUrl ?? "").trim(), eatOutGuide: String(p.eatOutGuide ?? "") };
  const problem = programmeProblem(v);
  if (problem) return { ok: false, error: problem };
  return asUser(coach, async (c) => {
    if (!(await mine(c, coach, groupId))) return gone;
    const have = await one<{ n: number }>(c, "select count(*)::int n from coach_group_member where group_id = $1", [groupId]);
    if ((have?.n ?? 0) > v.cap) return { ok: false as const, error: `${have!.n} people are already in. Spaces can't go below that.` };
    await c.query(
      `insert into group_programme (group_id, starts_on, ends_on, member_cap, whatsapp_url, eat_out_guide) values ($1,$2,$3,$4,$5,$6)
       on conflict (group_id) do update set starts_on = excluded.starts_on, ends_on = excluded.ends_on, member_cap = excluded.member_cap,
         whatsapp_url = excluded.whatsapp_url, eat_out_guide = excluded.eat_out_guide`,
      [groupId, v.startsOn, v.endsOn, v.cap, v.whatsappUrl, v.eatOutGuide]);
    return { ok: true as const };
  });
}

/** One tap: the Shred 8 group with its dates, 20 spaces and the four Tuesday calls (no Zoom links yet). */
export async function setUpShred8(coach: Who): Promise<R<{ id: string }>> {
  if (coach.role !== "coach") return notRhys;
  return asUser(coach, async (c) => {
    const exists = await one<{ id: string }>(c, "select g.id from coach_group g join group_programme p on p.group_id = g.id where g.coach_id = $1 and g.name = $2 and g.archived_at is null", [coach.userId, SHRED8.name]);
    if (exists) return { ok: true as const, id: exists.id };
    const id = uuid();
    await c.query("insert into coach_group (id, coach_id, name) values ($1, $2, $3)", [id, coach.userId, SHRED8.name]);
    await c.query("insert into group_programme (group_id, starts_on, ends_on, member_cap) values ($1,$2,$3,$4)", [id, SHRED8.startsOn, SHRED8.endsOn, SHRED8.cap]);
    for (const k of SHRED8.calls) await c.query("insert into group_call (id, group_id, day, at_time, title) values ($1,$2,$3,$4,$5)", [uuid(), id, k.day, k.atTime, k.title]);
    return { ok: true as const, id };
  });
}

export async function saveCall(coach: Who, groupId: string, callId: string | null, input: CallInput): Promise<R> {
  if (coach.role !== "coach") return notRhys;
  if (!isUuid(groupId) || (callId !== null && !isUuid(callId))) return gone;
  const v = { day: input.day, atTime: input.atTime, title: String(input.title ?? "").trim(), zoomUrl: String(input.zoomUrl ?? "").trim() };
  const problem = callProblem(v);
  if (problem) return { ok: false, error: problem };
  return asUser(coach, async (c) => {
    if (!(await mine(c, coach, groupId))) return gone;
    if (callId) {
      const r = await c.query("update group_call set day = $3, at_time = $4, title = $5, zoom_url = $6 where id = $1 and group_id = $2", [callId, groupId, v.day, v.atTime, v.title, v.zoomUrl]);
      return r.rowCount ? { ok: true as const } : { ok: false as const, error: "That call's gone." };
    }
    await c.query("insert into group_call (id, group_id, day, at_time, title, zoom_url) values ($1,$2,$3,$4,$5,$6)", [uuid(), groupId, v.day, v.atTime, v.title, v.zoomUrl]);
    return { ok: true as const };
  });
}

export async function removeCall(coach: Who, groupId: string, callId: string): Promise<R> {
  if (coach.role !== "coach" || !isUuid(groupId) || !isUuid(callId)) return notRhys;
  const r = await asUser(coach, (c) => c.query("delete from group_call where id = $1 and group_id = $2", [callId, groupId]));
  return (r.rowCount ?? 0) > 0 ? { ok: true } : { ok: false, error: "That call's gone." };
}
