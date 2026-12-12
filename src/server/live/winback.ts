import "server-only";
import { all, asUser, one, type Who } from "../db";
import { isUuid } from "../crypto";
import { londonDate } from "../env";
import { hideUntil, NOTE_MAX, winBackList, type PastFacts, type PastRow } from "@/domain/coaching/winback";

/**
 * Past clients for Rhys to maybe say hello to (/rhys/clients?past). Read as Rhys through asUser
 * (RLS), worked out fresh each time. Only Rhys's own "Mark as contacted" and "Not now" are kept,
 * in winback_note, which clients can't read. Nothing is sent from here.
 */

const TZ = "Europe/London";

export async function pastClients(coach: Who, today = londonDate()): Promise<PastRow[]> {
  if (coach.role !== "coach") return [];
  return asUser(coach, async (c) => {
    const rows = await all<Omit<PastFacts, "sets" | "lastContact"> & { fullName: string; contactedOn: string | null; note: string | null }>(c, `
      select cl.id, cl.preferred_name name, coalesce(cl.full_name, cl.preferred_name) "fullName", cl.status::text status,
             to_char((cl.archived_at at time zone '${TZ}')::date, 'YYYY-MM-DD') "archivedOn",
             to_char((cl.paused_at at time zone '${TZ}')::date, 'YYYY-MM-DD') "pausedOn",
             to_char(coalesce(
               (select s.ends_on from subscription_mirror s where s.client_id = cl.id and s.status in ('ended', 'ending') and s.ends_on < $1::date),
               (select max(n.ends_on) from client_notice n where n.client_id = cl.id and n.withdrawn_at is null and n.ends_on < $1::date)), 'YYYY-MM-DD') "endedOn",
             to_char(coalesce(cl.started_on, (cl.created_at at time zone '${TZ}')::date), 'YYYY-MM-DD') "startOn",
             to_char(w.contacted_on, 'YYYY-MM-DD') "contactedOn", w.note, to_char(w.hidden_until, 'YYYY-MM-DD') "hiddenUntil"
        from client cl left join winback_note w on w.client_id = cl.id
       where cl.status in ('archived', 'paused')
          or exists (select 1 from subscription_mirror s where s.client_id = cl.id and s.status in ('ended', 'ending') and s.ends_on < $1::date)
          or exists (select 1 from client_notice n where n.client_id = cl.id and n.withdrawn_at is null and n.ends_on < $1::date)`, [today]);
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    // working sets only (the domain drops warm-ups and technique sets); exercise_id is what they actually did
    const sets = await all<{ client_id: string; exerciseId: string; name: string; type: string; loadKg: number | null; reps: number | null; day: string }>(c, `
      select l.client_id, l.exercise_id "exerciseId", e.name, l.type::text "type", l.load_kg::float8 "loadKg", l.reps,
             to_char((l.completed_at at time zone '${TZ}')::date, 'YYYY-MM-DD') "day"
        from logged_set l join exercise e on e.id = l.exercise_id join workout_session s on s.id = l.session_id and s.status = 'finished'
       where l.client_id = any($1::uuid[]) and l.completed_at is not null and l.load_kg > 0 and l.reps between 1 and 12`, [ids]);
    const facts: PastFacts[] = rows.map((r) => ({
      id: r.id, name: r.name, status: r.status, archivedOn: r.archivedOn, pausedOn: r.pausedOn, endedOn: r.endedOn, startOn: r.startOn,
      hiddenUntil: r.hiddenUntil, lastContact: r.contactedOn ? { on: r.contactedOn, note: r.note } : null,
      sets: sets.filter((s) => s.client_id === r.id),
    }));
    const full = new Map(rows.map((r) => [r.id, r.fullName]));
    return winBackList(facts, today).map((p) => ({ ...p, fullName: full.get(p.clientId) ?? p.name }));
  });
}

/** "Mark as contacted": today's date and a few words. Shows on the row; never sent anywhere. */
export async function markContacted(coach: Who, clientId: string, note: string, today = londonDate()): Promise<{ ok: boolean; error?: string }> {
  if (coach.role !== "coach" || !isUuid(clientId)) return { ok: false, error: "No such client." };
  const n = note.trim();
  if (n.length > NOTE_MAX) return { ok: false, error: `Keep the note under ${NOTE_MAX} characters.` };
  return asUser(coach, async (c) => {
    const r = await one<{ client_id: string }>(c, `
      insert into winback_note (client_id, coach_id, contacted_on, note) select id, $2, $3, $4 from client where id = $1
      on conflict (client_id) do update set contacted_on = excluded.contacted_on, note = excluded.note, updated_at = now() returning client_id`,
      [clientId, coach.userId, today, n || null]);
    return r ? { ok: true } : { ok: false, error: "No such client." };
  });
}

/** "Not now": off the list for 60 days. */
export async function hidePast(coach: Who, clientId: string, today = londonDate()): Promise<{ ok: boolean }> {
  if (coach.role !== "coach" || !isUuid(clientId)) return { ok: false };
  return asUser(coach, async (c) => {
    const r = await one<{ client_id: string }>(c, `
      insert into winback_note (client_id, coach_id, hidden_until) select id, $2, $3 from client where id = $1
      on conflict (client_id) do update set hidden_until = excluded.hidden_until, updated_at = now() returning client_id`, [clientId, coach.userId, hideUntil(today)]);
    return { ok: !!r };
  });
}

/** Undo for "Not now": the client is back on Past clients. Keeps any contacted date and note. */
export async function unhidePast(coach: Who, clientId: string): Promise<{ ok: boolean }> {
  if (coach.role !== "coach" || !isUuid(clientId)) return { ok: false };
  return asUser(coach, async (c) => {
    const r = await one<{ client_id: string }>(c, `update winback_note set hidden_until = null, updated_at = now() where client_id = $1 returning client_id`, [clientId]);
    return { ok: !!r };
  });
}
