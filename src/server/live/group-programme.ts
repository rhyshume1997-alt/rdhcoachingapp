import "server-only";
import { all, asUser, one, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { INVITE_MESSAGE_MAX, MAX_SIGNUPS_AT_ONCE, type Signup } from "@/domain/coaching/group-logins";
import { callProblem, programmeProblem, SHRED8, type CallInput, type ProgrammeInput } from "@/domain/coaching/group-programme";

/**
 * A group as a dated programme (Shred 8): its settings, its calls, and the cap on people. Coach-only
 * writes through RLS; a member reads their own group's rows and nothing else.
 */

export interface Programme extends ProgrammeInput { groupId: string; inviteMessage: string; e1rmFormula: "epley" | "brzycki"; afterNote: string }
export interface Call { id: string; day: string; atTime: string; title: string; zoomUrl: string }
type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const notRhys = { ok: false as const, error: "Only Rhys can do that." };
const gone = { ok: false as const, error: "That group's gone." };

const PROG_SQL = `select group_id "groupId", to_char(starts_on, 'YYYY-MM-DD') "startsOn", to_char(ends_on, 'YYYY-MM-DD') "endsOn",
  member_cap cap, whatsapp_url "whatsappUrl", eat_out_guide "eatOutGuide", invite_message "inviteMessage", e1rm_formula "e1rmFormula", after_note "afterNote" from group_programme`;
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
  const v = { startsOn: p.startsOn, endsOn: p.endsOn, cap: Number(p.cap), whatsappUrl: String(p.whatsappUrl ?? "").trim(), eatOutGuide: String(p.eatOutGuide ?? ""), e1rmFormula: p.e1rmFormula, afterNote: p.afterNote === undefined ? undefined : String(p.afterNote) };
  const problem = programmeProblem(v);
  if (problem) return { ok: false, error: problem };
  return asUser(coach, async (c) => {
    if (!(await mine(c, coach, groupId))) return gone;
    const have = await one<{ n: number }>(c, "select count(*)::int n from coach_group_member where group_id = $1", [groupId]);
    if ((have?.n ?? 0) > v.cap) return { ok: false as const, error: `${have!.n} people are already in. Spaces can't go below that.` };
    await c.query(
      `insert into group_programme (group_id, starts_on, ends_on, member_cap, whatsapp_url, eat_out_guide, e1rm_formula, after_note) values ($1,$2,$3,$4,$5,$6,coalesce($7,'epley'),coalesce($8,''))
       on conflict (group_id) do update set starts_on = excluded.starts_on, ends_on = excluded.ends_on, member_cap = excluded.member_cap,
         whatsapp_url = excluded.whatsapp_url, eat_out_guide = excluded.eat_out_guide,
         e1rm_formula = coalesce($7, group_programme.e1rm_formula), after_note = coalesce($8, group_programme.after_note)`,
      [groupId, v.startsOn, v.endsOn, v.cap, v.whatsappUrl, v.eatOutGuide, v.e1rmFormula ?? null, v.afterNote ?? null]);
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
    await c.query("insert into group_programme (group_id, starts_on, ends_on, member_cap, after_note) values ($1,$2,$3,$4,$5)", [id, SHRED8.startsOn, SHRED8.endsOn, SHRED8.cap, SHRED8.afterNote]);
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

/**
 * Brings a bundle of paid people into the group in one go, all or none. Someone already one of
 * Rhys's clients (same email) is just added to the group and left exactly as they are; anyone else
 * becomes a new client who hasn't joined yet. Nobody's emailed. The group's space cap is checked
 * first, so a bundle that doesn't fit adds nobody.
 */
export async function addSignups(coach: Who, groupId: string, people: Signup[], tierId: string | null): Promise<R<{ created: number; reused: number }>> {
  if (coach.role !== "coach") return notRhys;
  if (!isUuid(groupId) || (tierId !== null && !isUuid(tierId))) return gone;
  if (!Array.isArray(people) || people.length === 0) return { ok: false, error: "Paste at least one person." };
  if (people.length > MAX_SIGNUPS_AT_ONCE) return { ok: false, error: `Up to ${MAX_SIGNUPS_AT_ONCE} at a time.` };
  const list = people.map((x) => ({ name: String(x.name ?? "").trim(), email: String(x.email ?? "").trim().toLowerCase() }));
  if (list.some((x) => !x.name || x.name.length > 60 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email) || x.email.length > 200)) return { ok: false, error: "One of those lines isn't a name and an email." };
  if (new Set(list.map((x) => x.email)).size !== list.length) return { ok: false, error: "Someone's in there twice." };
  return asUser(coach, async (c) => {
    if (!(await mine(c, coach, groupId))) return gone;
    const cap = await one<{ member_cap: number }>(c, "select member_cap from group_programme where group_id = $1", [groupId]);
    if (!cap) return { ok: false as const, error: "Set this group up as a programme first." };
    if (tierId && !(await one(c, "select 1 x from coaching_tier where id = $1", [tierId]))) return { ok: false as const, error: "Pick a tier." };
    const existing = await all<{ id: string; email: string }>(c, "select id, email from client where coach_id = $1 and email = any($2::text[]) and status::text <> 'archived'", [coach.userId, list.map((x) => x.email)]);
    const byEmail = new Map(existing.map((x) => [x.email.toLowerCase(), x.id]));
    const ids: string[] = [];
    let created = 0;
    for (const x of list) {
      let id = byEmail.get(x.email);
      if (!id) {
        id = uuid();
        await c.query("insert into client (id, coach_id, preferred_name, email, tier_id, status) values ($1,$2,$3,$4,$5,'invited')", [id, coach.userId, x.name, x.email, tierId]);
        created++;
      }
      ids.push(id);
    }
    const inAlready = new Set((await all<{ client_id: string }>(c, "select client_id from coach_group_member where group_id = $1", [groupId])).map((r) => r.client_id));
    const add = ids.filter((id) => !inAlready.has(id));
    if (inAlready.size + add.length > cap.member_cap) {
      const left = Math.max(0, cap.member_cap - inAlready.size);
      // throw so the new clients made above roll back with it: all or none
      throw new CapError(left === 0 ? `This group is full at ${cap.member_cap}. Raise the spaces first.` : `Only ${left} space${left === 1 ? "" : "s"} left, and that's ${add.length} people. Nobody was added.`);
    }
    if (add.length) await c.query("insert into coach_group_member (group_id, client_id) select $1, unnest($2::uuid[]) on conflict do nothing", [groupId, add]);
    return { ok: true as const, created, reused: list.length - created };
  }).catch((e) => { if (e instanceof CapError) return { ok: false as const, error: e.message }; throw e; });
}

class CapError extends Error {}

export async function saveInviteMessage(coach: Who, groupId: string, text: string): Promise<R> {
  if (coach.role !== "coach") return notRhys;
  if (!isUuid(groupId)) return gone;
  const t = String(text ?? "");
  if (t.length > INVITE_MESSAGE_MAX) return { ok: false, error: "That message is a bit long." };
  const r = await asUser(coach, (c) => c.query(
    "update group_programme set invite_message = $2 where group_id = $1 and exists (select 1 from coach_group g where g.id = group_id and g.coach_id = $3)", [groupId, t, coach.userId]));
  return (r.rowCount ?? 0) > 0 ? { ok: true } : gone;
}

/** Who in the group hasn't joined yet (so still needs a login link), for Rhys only. */
export async function pendingLogins(coach: Who, groupId: string): Promise<{ id: string; name: string; email: string | null }[]> {
  if (coach.role !== "coach" || !isUuid(groupId)) return [];
  return asUser(coach, (c) => all(c, `
    select cl.id, cl.preferred_name name, cl.email from coach_group_member m join client cl on cl.id = m.client_id
    join coach_group g on g.id = m.group_id
    where m.group_id = $1 and g.coach_id = $2 and cl.user_id is null and cl.status::text <> 'archived'
    order by lower(cl.preferred_name), cl.id`, [groupId, coach.userId]));
}
