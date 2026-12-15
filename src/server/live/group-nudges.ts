import "server-only";
import { all, asUser, one, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import { DEFAULT_NUDGES, NUDGE_KINDS, dueNudges, fillNudge, nudgeProblem, type NudgeKind, type NudgeMember, type NudgeSetting } from "@/domain/coaching/group-nudges";
import { inQuietHours } from "@/domain/coaching/automations";
import { deliver, londonTime, readPrefs } from "./reminders";

/**
 * Shred 8 nudges. Rhys edits each one's words, hour and on/off (a row only exists once he changes it,
 * until then the standing words apply). The tick sends them as notifications through
 * record_notification(), which also keeps everyone to 2 scheduled messages a day and writes each once.
 */

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export async function loadNudges(coach: Who, groupId: string): Promise<NudgeSetting[]> {
  if (coach.role !== "coach" || !isUuid(groupId)) return DEFAULT_NUDGES;
  const rows = await asUser(coach, (c) => all<NudgeSetting>(c, `select kind, enabled, title, body, hour::int "hour", gap_days::int "gapDays", repeat_days::int "repeatDays" from group_nudge where group_id = $1`, [groupId]));
  return NUDGE_KINDS.map((k) => rows.find((r) => r.kind === k) ?? DEFAULT_NUDGES.find((d) => d.kind === k)!);
}

export async function saveNudge(coach: Who, groupId: string, n: NudgeSetting): Promise<R> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can do that." };
  if (!isUuid(groupId) || !NUDGE_KINDS.includes(n.kind)) return { ok: false, error: "That group's gone." };
  const v: NudgeSetting = { kind: n.kind, enabled: Boolean(n.enabled), title: String(n.title ?? "").trim(), body: String(n.body ?? "").trim(), hour: Number(n.hour), gapDays: Number(n.gapDays), repeatDays: Number(n.repeatDays) };
  const problem = nudgeProblem(v);
  if (problem) return { ok: false, error: problem };
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 x from coach_group where id = $1 and coach_id = $2 and archived_at is null", [groupId, coach.userId]))) return { ok: false as const, error: "That group's gone." };
    await c.query(`
      insert into group_nudge (group_id, kind, enabled, title, body, hour, gap_days, repeat_days) values ($1,$2,$3,$4,$5,$6,$7,$8)
      on conflict (group_id, kind) do update set enabled = excluded.enabled, title = excluded.title, body = excluded.body, hour = excluded.hour, gap_days = excluded.gap_days, repeat_days = excluded.repeat_days`,
      [groupId, v.kind, v.enabled, v.title, v.body, v.hour, v.gapDays, v.repeatDays]);
    return { ok: true as const };
  });
}

/** Sends whatever's due for this coach's programme groups right now. Called from runTick(). */
export async function groupNudgeTick(coach: Who, now = new Date()): Promise<{ sent: number }> {
  const today = londonDate(now);
  const time = londonTime(now);
  const hour = Number(time.slice(0, 2));
  const groups = await asUser(coach, (c) => all<{ id: string; startsOn: string; endsOn: string }>(c, `
    select g.id, to_char(p.starts_on,'YYYY-MM-DD') "startsOn", to_char(p.ends_on,'YYYY-MM-DD') "endsOn"
    from coach_group g join group_programme p on p.group_id = g.id
    where g.coach_id = $1 and g.archived_at is null and $2::date between p.starts_on - 1 and p.ends_on`, [coach.userId, today]));
  let sent = 0;
  for (const g of groups) {
    const settings = await loadNudges(coach, g.id);
    const todo = await asUser(coach, async (c) => {
      const mem = await all<{ id: string; name: string; joined: boolean; paused: boolean; tracker: "app" | "mfp" | null; last: string | null; lastNudge: string | null; email: string | null }>(c, `
        select cl.id, cl.preferred_name name, cl.user_id is not null joined, cl.status::text = 'paused' paused, pf.tracker, cl.email,
               (select to_char(max(l.day),'YYYY-MM-DD') from nutrition_log l where l.client_id = cl.id and l.day <= $2::date) last,
               (select to_char(max((n.sent_at at time zone 'Europe/London')::date),'YYYY-MM-DD') from notification n where n.client_id = cl.id and n.kind = 'gn_stopped') "lastNudge"
        from coach_group_member m join client cl on cl.id = m.client_id
        left join group_member_pref pf on pf.group_id = m.group_id and pf.client_id = cl.id
        where m.group_id = $1 and cl.status::text <> 'archived'`, [g.id, today]);
      const facts: NudgeMember[] = mem.map((m) => ({ clientId: m.id, name: m.name.split(/\s+/)[0] ?? m.name, joined: m.joined, paused: m.paused, tracker: m.tracker, lastTrackedDay: m.last, lastStoppedNudgeDay: m.lastNudge }));
      const due = dueNudges({ groupId: g.id, today, hour, startsOn: g.startsOn, endsOn: g.endsOn, settings, members: facts });
      const out: { clientId: string; kind: NudgeKind; title: string; body: string; key: string; email: string | null }[] = [];
      for (const d of due) {
        const prefs = await readPrefs(c, d.clientId);
        if (inQuietHours(time, prefs.quiet)) continue; // never in quiet hours: the next tick tries again
        const push = Boolean((await one<{ p: boolean }>(c, "select client_has_push($1) p", [d.clientId]))?.p);
        if (!push) continue; // a nudge is a notification: with no phone allowed there's nothing to send
        const s = settings.find((x) => x.kind === d.kind)!;
        const name = facts.find((f) => f.clientId === d.clientId)!.name;
        const title = fillNudge(s.title, name), body = fillNudge(s.body, name);
        const row = await one<{ id: string | null }>(c, "select record_notification($1, $2, $3, $4, $5, 'push') id", [d.clientId, `gn_${d.kind}`, d.key, title, body]);
        if (row?.id) out.push({ clientId: d.clientId, kind: d.kind, title, body, key: d.key, email: mem.find((m) => m.id === d.clientId)?.email ?? null });
      }
      return out;
    });
    for (const t of todo) {
      await deliver(coach, { clientId: t.clientId, kind: `gn_${t.kind}`, title: t.title, body: t.body, channel: "push", key: t.key, email: t.email, url: "/app/group" }, false);
      sent++;
    }
  }
  return { sent };
}
