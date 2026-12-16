import "server-only";
import { all, asUser, one, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";
import { groupProblem, planBulkAdd, MAX_GROUPS, MAX_GROUP_MEMBERS, type GroupWords } from "@/domain/coaching/groups";

/**
 * Group coaching. Rhys's groups are coach-only rows (RLS: is_my_coach_row); a member reads their own
 * group's name, welcome and focus and nothing about who else is in it. Adding people goes through
 * RLS too, so only Rhys's own clients can ever be put in a group.
 */

export interface GroupRow { id: string; name: string; members: number; focus: string; focusOn: string | null }
export interface GroupMember { id: string; name: string; fullName: string; joined: boolean; status: string; tierName: string | null }
export interface GroupDetail extends GroupWords { id: string; focusOn: string | null; members: GroupMember[]; candidates: { id: string; name: string; tierName: string | null }[] }
export interface MyGroup { id: string; name: string; welcome: string; focus: string; focusOn: string | null }

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const notRhys = { ok: false as const, error: "Only Rhys can do that." };

export async function listGroups(coach: Who): Promise<GroupRow[]> {
  if (coach.role !== "coach") return [];
  return asUser(coach, (c) => all<GroupRow>(c, `
    select g.id, g.name, g.focus, to_char(g.focus_on, 'YYYY-MM-DD') "focusOn",
           (select count(*)::int from coach_group_member m where m.group_id = g.id) members
    from coach_group g where g.coach_id = $1 and g.archived_at is null order by g.created_at, g.id`, [coach.userId]));
}

export async function loadGroup(coach: Who, id: string): Promise<GroupDetail | null> {
  if (coach.role !== "coach" || !isUuid(id)) return null;
  return asUser(coach, async (c) => {
    const g = await one<{ id: string; name: string; welcome: string; focus: string; focusOn: string | null }>(c,
      `select id, name, welcome, focus, to_char(focus_on, 'YYYY-MM-DD') "focusOn" from coach_group where id = $1 and coach_id = $2 and archived_at is null`, [id, coach.userId]);
    if (!g) return null;
    const members = await all<GroupMember>(c, `
      select cl.id, cl.preferred_name name, coalesce(cl.full_name, cl.preferred_name) "fullName", cl.user_id is not null joined, cl.status::text status, t.name "tierName"
      from coach_group_member m join client cl on cl.id = m.client_id left join coaching_tier t on t.id = cl.tier_id
      where m.group_id = $1 order by lower(coalesce(cl.full_name, cl.preferred_name)), cl.id`, [id]);
    const candidates = await all<{ id: string; name: string; tierName: string | null }>(c, `
      select cl.id, coalesce(cl.full_name, cl.preferred_name) name, t.name "tierName"
      from client cl left join coaching_tier t on t.id = cl.tier_id
      where cl.coach_id = $1 and cl.status::text <> 'archived'
        and not exists (select 1 from coach_group_member m where m.group_id = $2 and m.client_id = cl.id)
      order by lower(coalesce(cl.full_name, cl.preferred_name)), cl.id`, [coach.userId, id]);
    return { ...g, members, candidates };
  });
}

export async function createGroup(coach: Who, input: { name: string }): Promise<R<{ id: string }>> {
  if (coach.role !== "coach") return notRhys;
  const name = String(input.name ?? "").trim();
  const problem = groupProblem({ name, welcome: "", focus: "" });
  if (problem) return { ok: false, error: problem };
  return asUser(coach, async (c) => {
    const n = await one<{ n: number }>(c, "select count(*)::int n from coach_group where coach_id = $1 and archived_at is null", [coach.userId]);
    if ((n?.n ?? 0) >= MAX_GROUPS) return { ok: false as const, error: `You've got ${MAX_GROUPS} groups. Archive one first.` };
    const id = uuid();
    await c.query("insert into coach_group (id, coach_id, name) values ($1, $2, $3)", [id, coach.userId, name]);
    return { ok: true as const, id };
  });
}

/** Changes the name, the welcome and this week's focus. The focus date moves only when the focus words do. */
export async function saveGroupWords(coach: Who, id: string, words: GroupWords): Promise<R> {
  if (coach.role !== "coach") return notRhys;
  if (!isUuid(id)) return { ok: false, error: "That group's gone." };
  const w = { name: String(words.name ?? "").trim(), welcome: String(words.welcome ?? "").trim(), focus: String(words.focus ?? "").trim() };
  const problem = groupProblem(w);
  if (problem) return { ok: false, error: problem };
  return asUser(coach, async (c) => {
    const r = await c.query(
      `update coach_group set name = $3, welcome = $4, focus = $5,
         focus_on = case when focus is distinct from $5 then $6::date else focus_on end
       where id = $1 and coach_id = $2 and archived_at is null`, [id, coach.userId, w.name, w.welcome, w.focus, londonDate()]);
    return r.rowCount ? { ok: true as const } : { ok: false as const, error: "That group's gone." };
  });
}

export async function archiveGroup(coach: Who, id: string): Promise<R> {
  if (coach.role !== "coach" || !isUuid(id)) return notRhys;
  const r = await asUser(coach, (c) => c.query("update coach_group set archived_at = now() where id = $1 and coach_id = $2 and archived_at is null", [id, coach.userId]));
  return (r.rowCount ?? 0) > 0 ? { ok: true } : { ok: false, error: "That group's gone." };
}

/**
 * Puts a bundle of people in at once: all of them or none. Anyone who isn't Rhys's own client is
 * refused (Postgres checks it again), and anyone already in is skipped rather than doubled.
 */
export async function addGroupMembers(coach: Who, groupId: string, clientIds: string[]): Promise<R<{ added: number; already: number }>> {
  if (coach.role !== "coach") return notRhys;
  if (!isUuid(groupId) || !Array.isArray(clientIds) || clientIds.some((x) => !isUuid(x))) return { ok: false, error: "Pick the people to add." };
  if (clientIds.length === 0) return { ok: false, error: "Pick at least one person." };
  return asUser(coach, async (c) => {
    const g = await one(c, "select 1 x from coach_group where id = $1 and coach_id = $2 and archived_at is null", [groupId, coach.userId]);
    if (!g) return { ok: false as const, error: "That group's gone." };
    const mine = await all<{ id: string }>(c, "select id from client where coach_id = $1 and id = any($2::uuid[]) and status::text <> 'archived'", [coach.userId, clientIds]);
    if (mine.length !== new Set(clientIds).size) return { ok: false as const, error: "One of those people isn't one of your clients." };
    const current = (await all<{ client_id: string }>(c, "select client_id from coach_group_member where group_id = $1", [groupId])).map((r) => r.client_id);
    const plan = planBulkAdd(current, clientIds);
    if (plan.tooMany) return { ok: false as const, error: `A group holds up to ${MAX_GROUP_MEMBERS} people.` };
    const cap = await one<{ member_cap: number }>(c, "select member_cap from group_programme where group_id = $1", [groupId]);
    if (cap && current.length + plan.add.length > cap.member_cap) {
      const left = Math.max(0, cap.member_cap - current.length);
      return { ok: false as const, error: left === 0 ? `This group is full at ${cap.member_cap}. Raise the spaces in Programme to add more.` : `Only ${left} space${left === 1 ? "" : "s"} left. Pick ${left} or fewer, or raise the spaces in Programme.` };
    }
    if (plan.add.length) await c.query("insert into coach_group_member (group_id, client_id) select $1, unnest($2::uuid[]) on conflict do nothing", [groupId, plan.add]);
    return { ok: true as const, added: plan.add.length, already: plan.already.length };
  });
}

export async function removeGroupMember(coach: Who, groupId: string, clientId: string): Promise<R> {
  if (coach.role !== "coach" || !isUuid(groupId) || !isUuid(clientId)) return notRhys;
  const r = await asUser(coach, (c) => c.query("delete from coach_group_member where group_id = $1 and client_id = $2", [groupId, clientId]));
  return (r.rowCount ?? 0) > 0 ? { ok: true } : { ok: false, error: "They're not in this group." };
}

/** The groups this client is in: their own group's words only, never who else is in it. */
export async function myGroups(client: Who): Promise<MyGroup[]> {
  if (client.role !== "client") return [];
  return asUser(client, (c) => all<MyGroup>(c, `
    select g.id, g.name, g.welcome, g.focus, to_char(g.focus_on, 'YYYY-MM-DD') "focusOn"
    from coach_group g order by g.created_at, g.id`));
}
