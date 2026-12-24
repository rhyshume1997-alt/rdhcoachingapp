import "server-only";
import { checkFocus, type FocusInput } from "@/domain/coaching/published-focus";
import { writeFocus } from "./focus";
import { prepareNote } from "./voice";
import { cache } from "react";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { fromDbSetType, programmeProblems, toDbSetType, type ProgrammeBody } from "@/domain/coaching/programme";
import type { CheckinTemplate, CoachSetup, DailyQuestions, HabitDef, TierPlan, Versioned } from "@/domain/coaching/plans";
import { dailyProblems, isDailyBody, tidyDaily } from "@/domain/coaching/daily-questions";
import type { LibraryExercise } from "@/domain/training/swaps";
import { exerciseProblems, type ExerciseInput } from "@/domain/training/exercise-input";
import { MAX_IMPORT_ROWS } from "@/domain/training/exercise-csv";
import { londonDate } from "../env";
import { buildReplyExtras, type ReplyAttach } from "./review";
import type { ReplyExtras } from "@/domain/coaching/checkin-insights";
import { LOOM_ERROR, parseLoomUrl } from "@/domain/coaching/loom";
import { firstNameOf, importInputProblem, MAX_CLIENT_IMPORT, type ClientImportInput } from "@/domain/coaching/client-import";
import { mergeForm, type QuestionTweak } from "@/domain/coaching/client-questions";
import { pruneTierTweaks } from "./questions";

/**
 * Everything Rhys reads and writes. Every function runs through asUser(coach), so RLS only ever
 * shows Rhys's own clients, whatever the arguments say.
 */

export type ClientStatus = "invited" | "onboarding" | "active" | "paused" | "archived";
export interface ClientRow {
  id: string; name: string;
  /** what Rhys sees: the full name from an import, else the first name (name stays the first name) */
  fullName: string;
  email: string | null; status: ClientStatus; tierId: string | null; tierName: string | null;
  joined: boolean; lastSeen: string | null; lastSession: string | null; sessions14: number;
  checkinWaiting: number; lastCheckin: string | null; hasProgramme: boolean; hasTargets: boolean;
  /** sessions a week Rhys has planned: training days from the targets, else the programme's workouts (max 7) */
  plannedWeek: number;
}

export async function listClients(coach: Who): Promise<ClientRow[]> {
  return asUser(coach, (c) => all<ClientRow>(c, `
    select cl.id, cl.preferred_name name, coalesce(cl.full_name, cl.preferred_name) "fullName", cl.email, cl.status::text status, cl.tier_id "tierId", t.name "tierName",
           cl.user_id is not null joined, to_char(cl.last_seen_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "lastSeen",
           (select to_char(max((coalesce(s.finished_at, s.started_at) at time zone 'Europe/London')::date), 'YYYY-MM-DD') from workout_session s where s.client_id = cl.id and s.status = 'finished') "lastSession",
           (select count(*)::int from workout_session s where s.client_id = cl.id and s.status = 'finished' and s.started_at > now() - interval '14 days') "sessions14",
           (select count(*)::int from checkin k where k.client_id = cl.id and k.status = 'submitted' and k.coach_reply is null and k.reviewed_at is null) "checkinWaiting",
           (select to_char(max(k.submitted_at), 'YYYY-MM-DD') from checkin k where k.client_id = cl.id and k.status = 'submitted') "lastCheckin",
           exists (select 1 from programme p join programme_version v on v.programme_id = p.id and v.status = 'published' where p.client_id = cl.id and p.active) "hasProgramme",
           exists (select 1 from nutrition_target_version v where v.client_id = cl.id and v.status = 'published') "hasTargets",
           least(7, coalesce(
             nullif((select d.days_per_week from nutrition_day_target d join nutrition_target_version v on v.id = d.version_id and v.status = 'published' where v.client_id = cl.id and d.day_type = 'training' limit 1), 0),
             (select count(*)::int from workout_template t join programme_version v on v.id = t.programme_version_id and v.status = 'published' join programme p on p.id = v.programme_id and p.active where p.client_id = cl.id)))::int "plannedWeek"
      from client cl left join coaching_tier t on t.id = cl.tier_id
     order by (cl.status = 'archived'), (select count(*) from checkin k where k.client_id = cl.id and k.status = 'submitted' and k.coach_reply is null and k.reviewed_at is null) desc, cl.preferred_name`));
}

const emailOk = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 200;

export async function createClient(coach: Who, input: { name: string; email: string; tierId: string | null }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = input.name.trim(), email = input.email.trim().toLowerCase();
  if (!name || name.length > 60) return { ok: false, error: "Add their first name." };
  if (!emailOk(email)) return { ok: false, error: "That email doesn't look right." };
  return asUser(coach, async (c) => {
    if (await one(c, "select 1 from client where email = $1 and status <> 'archived'", [email])) return { ok: false, error: "You've already got a client with that email." };
    if (input.tierId && !(await one(c, "select 1 from coaching_tier where id = $1", [input.tierId]))) return { ok: false, error: "Pick a tier." };
    const id = uuid();
    await c.query("insert into client (id, coach_id, preferred_name, email, tier_id, status) values ($1,$2,$3,$4,$5,'invited')", [id, coach.userId, name, email, input.tierId]);
    return { ok: true, id };
  });
}

/**
 * Clients brought across from another app, all or none. Each one hasn't joined yet and hears
 * nothing until Rhys sends their invite. Weights go in through import_weight(), which only takes
 * kg for one of Rhys's clients who hasn't joined.
 */
export async function importClients(coach: Who, list: ClientImportInput[]): Promise<{ ok: true; added: number; weights: number } | { ok: false; error: string }> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can add clients." };
  if (!Array.isArray(list) || !list.length) return { ok: false, error: "Nothing to add." };
  if (list.length > MAX_CLIENT_IMPORT) return { ok: false, error: `Up to ${MAX_CLIENT_IMPORT} at a time.` };
  const today = londonDate();
  const emails = new Set<string>();
  for (const x of list) {
    const bad = importInputProblem(x, today);
    if (bad) return { ok: false, error: bad };
    const e = x.email.trim().toLowerCase();
    if (emails.has(e)) return { ok: false, error: `${e} is in there twice.` };
    emails.add(e);
  }
  return asUser(coach, async (c) => {
    const tiers = new Set((await all<{ id: string }>(c, "select id from coaching_tier where archived_at is null")).map((t) => t.id));
    let added = 0, weights = 0;
    for (const x of list) {
      const email = x.email.trim().toLowerCase();
      if (x.tierId && !tiers.has(x.tierId)) throw new ImportRefused(`${x.name}: pick a tier.`);
      if (await one(c, "select 1 from client where email = $1 and status <> 'archived'", [email])) throw new ImportRefused(`${x.name} (${email}) is already one of your clients.`);
      const id = uuid();
      // the app calls them by their first name; the full name from the sheet is kept for Rhys
      const name = x.name.trim().replace(/\s+/g, " ");
      await c.query("insert into client (id, coach_id, preferred_name, full_name, email, tier_id, status, started_on, date_of_birth) values ($1,$2,$3,$4,$5,$6,'invited',$7,$8)",
        [id, coach.userId, x.first?.trim() || firstNameOf(name), name, email, x.tierId, x.startedOn, x.dob]);
      added++;
      const put = async (d: string, kg: number) => {
        const r = await one<{ ok: boolean }>(c, "select import_weight($1, $2::date, $3) ok", [id, d, kg]);
        if (r?.ok) weights++;
      };
      if (x.startKg != null && x.startedOn) await put(x.startedOn, x.startKg);
      if (x.currentKg != null) await put(today, x.currentKg);
    }
    return { ok: true as const, added, weights };
  }).catch((err) => {
    if (err instanceof ImportRefused) return { ok: false as const, error: err.message };
    throw err;
  });
}

export async function updateClient(coach: Who, id: string, patch: { name?: string; email?: string; tierId?: string; status?: ClientStatus }): Promise<{ ok: boolean; error?: string }> {
  if (!isUuid(id)) return { ok: false, error: "No such client." };
  return asUser(coach, async (c) => {
    const cl = await one<{ user_id: string | null }>(c, "select user_id from client where id = $1", [id]);
    if (!cl) return { ok: false, error: "No such client." };
    if (patch.name !== undefined) {
      const n = patch.name.trim();
      if (!n || n.length > 60) return { ok: false, error: "Add their first name." };
      await c.query("update client set preferred_name = $2 where id = $1", [id, n]);
    }
    if (patch.email !== undefined) {
      if (cl.user_id) return { ok: false, error: "They've joined, so their email is their login. It can't change here yet." };
      const e = patch.email.trim().toLowerCase();
      if (!emailOk(e)) return { ok: false, error: "That email doesn't look right." };
      await c.query("update client set email = $2 where id = $1", [id, e]);
    }
    if (patch.tierId !== undefined) {
      if (!(await one(c, "select 1 from coaching_tier where id = $1", [patch.tierId]))) return { ok: false, error: "Pick a tier." };
      await c.query("update client set tier_id = $2 where id = $1", [id, patch.tierId]);
    }
    if (patch.status !== undefined) {
      if (!["active", "paused", "archived"].includes(patch.status)) return { ok: false, error: "Unknown status." };
      if (patch.status === "active" && !cl.user_id) return { ok: false, error: "They're active once they've joined." };
      await c.query("update client set status = $2::client_status, archived_at = case when $2 = 'archived' then now() else null end, retention_until = case when $2 = 'archived' then current_date + 365 else null end where id = $1", [id, patch.status]);
    }
    await audit(c, coach, id, "client.update", Object.keys(patch).join(","));
    return { ok: true };
  });
}

// The layout and tab share this read in a single server render only.
export const getClient = cache(async (coach: Who, id: string) => {
  if (!isUuid(id)) return null;
  return asUser(coach, (c) => one<{ id: string; name: string; fullName: string; email: string | null; status: ClientStatus; tierId: string | null; joined: boolean; startedOn: string | null; inviteLive: boolean; inviteExpires: string | null }>(c, `
    select cl.id, cl.preferred_name name, coalesce(cl.full_name, cl.preferred_name) "fullName", cl.email, cl.status::text status, cl.tier_id "tierId", cl.user_id is not null joined, to_char(cl.started_on, 'YYYY-MM-DD') "startedOn",
           exists (select 1 from client_invite i where i.client_id = cl.id and i.used_at is null and i.revoked_at is null and i.expires_at > now()) "inviteLive",
           (select to_char(max(i.expires_at), 'YYYY-MM-DD') from client_invite i where i.client_id = cl.id and i.used_at is null and i.revoked_at is null) "inviteExpires"
      from client cl where cl.id = $1`, [id]));
});

export function tierOptions(coach: Who) {
  return asUser(coach, c => all<{ id: string; name: string }>(c,
    "select id, name from coaching_tier where archived_at is null order by sort, name"));
}

// Overview only displays the published workout titles and whether a draft exists.
export function programmeSummary(coach: Who, clientId: string) {
  return asUser(coach, c => one<{ name: string; version: number | null; publishedAt: string | null; titles: string[]; draft: boolean }>(c, `
    select p.name, v.version, to_char(v.published_at, 'YYYY-MM-DD') "publishedAt",
      array(select t.title from workout_template t where t.programme_version_id = v.id order by t.position) titles,
      exists(select 1 from programme_version d where d.programme_id = p.id and d.status = 'draft') draft
    from programme p left join programme_version v on v.programme_id = p.id and v.status = 'published'
    where p.client_id = $1 and p.active`, [clientId]));
}

async function audit(c: Tx, who: Who, clientId: string | null, action: string, detail = "") {
  await c.query("insert into audit_log (actor_id, client_id, action, target) values ($1,$2,$3,$4)", [who.userId, clientId, action, detail.slice(0, 200) || null]);
}

/* ------------------------------ exercise library ------------------------------ */

export interface LiveExercise extends LibraryExercise { archived: boolean }

const EX_COLS = `id, name, loading::text loading, bodyweight_fraction::float "bodyweightFraction", count_both_sides "countBothSides", coalesce(movement, 'other') movement,
  primary_muscles "primary", secondary_muscles "secondary", coalesce(kit, 'other') kit, coalesce(equipment, '') equipment, default_increment_kg::float "incrementKg",
  cues, coalesce(movement_pattern, 'arms') pattern, is_compound compound, allowed_techniques techniques, demo_url, demo_label, demo_media_id, archived_at is not null archived`;

export function rowToExercise(r: Record<string, unknown>): LiveExercise {
  const { demo_url, demo_label, demo_media_id, bodyweightFraction, ...rest } = r as Record<string, unknown> & { demo_url: string | null; demo_label: string | null; demo_media_id: string | null; bodyweightFraction: number | null };
  return {
    ...(rest as unknown as LiveExercise), ...(bodyweightFraction != null ? { bodyweightFraction } : {}),
    ...(demo_url ? { demo: { url: demo_url, label: demo_label ?? "Demo" } } : {}),
    ...(demo_media_id ? { clip: `/api/clips/${demo_media_id}` } : {}),
  };
}

export async function listExercises(who: Who, c?: Tx): Promise<LiveExercise[]> {
  const run = (tx: Tx) => all(tx, `select ${EX_COLS} from exercise order by name`).then((rows) => rows.map(rowToExercise));
  return c ? run(c) : asUser(who, run);
}

export type { ExerciseInput } from "@/domain/training/exercise-input";
export { exerciseProblems } from "@/domain/training/exercise-input";

export async function saveExercise(coach: Who, e: ExerciseInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const bad = exerciseProblems(e);
  if (bad.length) return { ok: false, error: bad[0]! };
  return asUser(coach, (c) => writeExercise(c, coach, e));
}

/**
 * Saves a checked spreadsheet in one go: every row or none. Each row goes through the same
 * checks as the form, so a file can't sneak in anything the form would refuse.
 */
export async function importExercises(coach: Who, list: ExerciseInput[]): Promise<{ ok: true; added: number; updated: number } | { ok: false; error: string }> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can add exercises." };
  if (!Array.isArray(list) || !list.length) return { ok: false, error: "Nothing to add." };
  if (list.length > MAX_IMPORT_ROWS) return { ok: false, error: `Up to ${MAX_IMPORT_ROWS} at a time.` };
  const names = new Set<string>();
  for (const e of list) {
    const bad = exerciseProblems(e);
    if (bad.length) return { ok: false, error: `${e.name || "A row"}: ${bad[0]}` };
    const k = e.name.trim().toLowerCase();
    if (names.has(k)) return { ok: false, error: `${e.name} is in there twice.` };
    names.add(k);
  }
  return asUser(coach, async (c) => {
    let added = 0, updated = 0;
    for (const e of list) {
      const r = await writeExercise(c, coach, e);
      if (!r.ok) throw new ImportRefused(`${e.name}: ${r.error}`);
      if (e.id) updated++; else added++;
    }
    return { ok: true as const, added, updated };
  }).catch((err) => {
    if (err instanceof ImportRefused) return { ok: false as const, error: err.message };
    throw err;
  });
}
class ImportRefused extends Error {}

async function writeExercise(c: Tx, coach: Who, e: ExerciseInput): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  {
    const dup = await one(c, "select 1 from exercise where coach_id = $1 and lower(name) = lower($2) and id <> coalesce($3::uuid, '00000000-0000-0000-0000-000000000000')", [coach.userId, e.name.trim(), e.id && isUuid(e.id) ? e.id : null]);
    if (dup) return { ok: false, error: "There's already an exercise with that name." };
    const vals = [e.name.trim(), e.equipment.trim().slice(0, 40), e.loading, e.movement.trim().slice(0, 40) || "other", e.primary.slice(0, 6), e.secondary.slice(0, 6), e.kit.trim().slice(0, 40) || "other",
      e.incrementKg, e.cues.map((x) => x.trim()).filter(Boolean), e.pattern, e.compound, e.techniques, e.demoUrl.trim() || null];
    if (e.id) {
      if (!isUuid(e.id)) return { ok: false, error: "No such exercise." };
      const r = await c.query(`update exercise set name=$2, equipment=$3, loading=$4::loading_convention, movement=$5, primary_muscles=$6, secondary_muscles=$7, kit=$8,
        default_increment_kg=$9, cues=$10, movement_pattern=$11, is_compound=$12, allowed_techniques=$13, demo_url=$14, demo_label = case when $14::text is null then null else coalesce(demo_label, 'Demo') end,
        archived_at = case when $15 then coalesce(archived_at, now()) else null end where id = $1`, [e.id, ...vals, !!e.archived]);
      if (!r.rowCount) return { ok: false, error: "No such exercise." };
      return { ok: true, id: e.id };
    }
    const id = uuid();
    await c.query(`insert into exercise (id, coach_id, name, equipment, loading, movement, primary_muscles, secondary_muscles, kit, default_increment_kg, cues, movement_pattern, is_compound, allowed_techniques, demo_url, demo_label, source)
      values ($1,$2,$3,$4,$5::loading_convention,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, case when $15::text is null then null else 'Demo' end, 'rdh')`, [id, coach.userId, ...vals]);
    return { ok: true, id };
  }
}

/* ------------------------------ programmes ------------------------------ */

export interface ProgrammeState { programmeId: string | null; published: { version: number; body: ProgrammeBody; publishedAt: string } | null; draft: ProgrammeBody | null }

export async function readVersion(c: Tx, versionId: string, name: string, timeFit: ProgrammeBody["timeFit"]): Promise<ProgrammeBody> {
  const rows = await all<{ wid: string; title: string; subtitle: string | null; wpos: number; eid: string | null; exercise_id: string; superset_group: string | null; coach_note: string | null; epos: number;
    type: string; reps_min: number; reps_max: number; rir: string | null; rest_seconds: number | null; load_drop_from_top: string | null; spos: number }>(c, `
    select t.id wid, t.title, t.subtitle, t.position wpos, e.id eid, e.exercise_id, e.superset_group, e.coach_note, e.position epos,
           s.type::text type, s.reps_min, s.reps_max, s.rir::text, s.rest_seconds, s.load_drop_from_top::text, s.position spos
      from workout_template t
      left join workout_exercise e on e.workout_template_id = t.id
      left join set_prescription s on s.workout_exercise_id = e.id
     where t.programme_version_id = $1
     order by t.position, e.position, s.position`, [versionId]);
  const workouts: ProgrammeBody["workouts"] = [];
  const wById = new Map<string, ProgrammeBody["workouts"][number]>();
  const eById = new Map<string, ProgrammeBody["workouts"][number]["exercises"][number]>();
  for (const r of rows) {
    let w = wById.get(r.wid);
    if (!w) { w = { title: r.title, ...(r.subtitle ? { subtitle: r.subtitle } : {}), exercises: [] }; wById.set(r.wid, w); workouts.push(w); }
    if (!r.eid) continue;
    let e = eById.get(r.eid);
    if (!e) { e = { exerciseId: r.exercise_id, ...(r.superset_group ? { supersetGroup: r.superset_group } : {}), ...(r.coach_note ? { note: r.coach_note } : {}), sets: [] }; eById.set(r.eid, e); w.exercises.push(e); }
    if (r.type) e.sets.push({ type: fromDbSetType(r.type), repsMin: r.reps_min, repsMax: r.reps_max, ...(r.rir != null ? { rir: Number(r.rir) } : {}), ...(r.rest_seconds != null ? { restSeconds: r.rest_seconds } : {}), ...(r.load_drop_from_top != null ? { loadDropFromTop: -Number(r.load_drop_from_top) } : {}) });
  }
  return { name, timeFit, workouts };
}

export async function loadProgramme(who: Who, clientId: string, c?: Tx): Promise<ProgrammeState> {
  const run = async (tx: Tx): Promise<ProgrammeState> => {
    const p = await one<{ id: string; name: string; time_fit: ProgrammeBody["timeFit"] }>(tx, "select id, name, time_fit from programme where client_id = $1 and active", [clientId]);
    if (!p) return { programmeId: null, published: null, draft: null };
    const pub = await one<{ id: string; version: number; published_at: string }>(tx, "select id, version, to_char(published_at, 'YYYY-MM-DD') published_at from programme_version where programme_id = $1 and status = 'published'", [p.id]);
    const draft = who.role === "coach" ? await one<{ id: string }>(tx, "select id from programme_version where programme_id = $1 and status = 'draft'", [p.id]) : null;
    return {
      programmeId: p.id,
      published: pub ? { version: pub.version, publishedAt: pub.published_at, body: await readVersion(tx, pub.id, p.name, p.time_fit) } : null,
      draft: draft ? await readVersion(tx, draft.id, p.name, p.time_fit) : null,
    };
  };
  return c ? run(c) : asUser(who, run);
}

/** Saves Rhys's edit. publish=false keeps it as the one draft; publish=true makes it the live version. */
export async function saveProgramme(coach: Who, clientId: string, body: ProgrammeBody, publish: boolean, note = ""): Promise<{ ok: true; version: number | null } | { ok: false; error: string }> {
  if (!isUuid(clientId)) return { ok: false, error: "No such client." };
  return asUser(coach, (c) => writeProgramme(c, coach, clientId, body, publish, note, "carry"));
}

/**
 * The write itself, in the caller's transaction. `source` is the template version it came from, or
 * "carry" for Rhys's own edit: that keeps where the version being edited came from, so a template
 * programme changed by hand still says which template it started as.
 */
export async function writeProgramme(c: Tx, coach: Who, clientId: string, body: ProgrammeBody, publish: boolean, note: string, source: string | null | "carry"): Promise<{ ok: true; version: number | null } | { ok: false; error: string }> {
  {
    if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return { ok: false, error: "No such client." };
    const known = new Set((await all<{ id: string }>(c, "select id from exercise where archived_at is null")).map((r) => r.id));
    const bad = programmeProblems(body, (id) => known.has(id));
    if (bad.length && publish) return { ok: false, error: bad.join(" ") };
    if (bad.some((b) => b.includes("library"))) return { ok: false, error: bad.join(" ") };
    let p = await one<{ id: string }>(c, "select id from programme where client_id = $1 and active for update", [clientId]);
    if (!p) {
      p = { id: uuid() };
      await c.query("insert into programme (id, client_id, name, time_fit) values ($1,$2,$3,$4)", [p.id, clientId, body.name.trim().slice(0, 80) || "Programme", JSON.stringify(body.timeFit)]);
    } else {
      await c.query("update programme set name = $2, time_fit = $3 where id = $1", [p.id, body.name.trim().slice(0, 80) || "Programme", JSON.stringify(body.timeFit)]);
    }
    const src = source !== "carry" ? source
      : (await one<{ s: string | null }>(c, "select source_template_version_id s from programme_version where programme_id = $1 and status in ('draft', 'published') order by (status = 'draft') desc limit 1", [p.id]))?.s ?? null;
    // the one draft is replaced wholesale
    const oldDraft = await one<{ id: string }>(c, "select id from programme_version where programme_id = $1 and status = 'draft'", [p.id]);
    if (oldDraft) await deleteVersion(c, oldDraft.id);
    const next = (await one<{ v: number }>(c, "select coalesce(max(version), 0) + 1 v from programme_version where programme_id = $1", [p.id]))!.v;
    const vid = uuid();
    if (publish) await c.query("update programme_version set status = 'superseded' where programme_id = $1 and status = 'published'", [p.id]);
    await c.query("insert into programme_version (id, programme_id, client_id, version, status, change_note, created_by, published_at, source_template_version_id) values ($1,$2,$3,$4,$5::version_status,$6,$7, case when $5 = 'published' then now() end, $8)",
      [vid, p.id, clientId, next, publish ? "published" : "draft", note.slice(0, 200) || null, coach.userId, src]);
    for (const [wi, w] of body.workouts.entries()) {
      const wid = uuid();
      await c.query("insert into workout_template (id, programme_version_id, client_id, position, title, subtitle) values ($1,$2,$3,$4,$5,$6)", [wid, vid, clientId, wi, w.title.trim().slice(0, 60) || `Workout ${wi + 1}`, w.subtitle?.trim().slice(0, 60) || null]);
      for (const [ei, e] of w.exercises.entries()) {
        if (!known.has(e.exerciseId)) continue;
        const eid = uuid();
        await c.query("insert into workout_exercise (id, workout_template_id, client_id, position, exercise_id, superset_group, coach_note) values ($1,$2,$3,$4,$5,$6,$7)", [eid, wid, clientId, ei, e.exerciseId, e.supersetGroup || null, e.note?.trim().slice(0, 300) || null]);
        for (const [si, s] of e.sets.entries()) {
          await c.query("insert into set_prescription (id, workout_exercise_id, client_id, position, type, reps_min, reps_max, rir, rest_seconds, load_drop_from_top) values ($1,$2,$3,$4,$5::set_type,$6,$7,$8,$9,$10)",
            [uuid(), eid, clientId, si, toDbSetType(s.type), clamp(s.repsMin, 1, 100), clamp(Math.max(s.repsMin, s.repsMax), 1, 100), s.rir ?? null, s.restSeconds ?? null, s.loadDropFromTop ? Math.abs(s.loadDropFromTop) : null]);
        }
      }
    }
    await audit(c, coach, clientId, publish ? "programme.publish" : "programme.draft", `v${next}`);
    return { ok: true, version: publish ? next : null };
  }
}
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(n) || lo)));

async function deleteVersion(c: Tx, vid: string) {
  await c.query("delete from set_prescription where workout_exercise_id in (select e.id from workout_exercise e join workout_template t on t.id = e.workout_template_id where t.programme_version_id = $1)", [vid]);
  await c.query("delete from workout_exercise where workout_template_id in (select id from workout_template where programme_version_id = $1)", [vid]);
  await c.query("delete from workout_template where programme_version_id = $1", [vid]);
  await c.query("delete from programme_version where id = $1 and status = 'draft'", [vid]);
}

export async function discardProgrammeDraft(coach: Who, clientId: string) {
  return asUser(coach, async (c) => {
    const d = await one<{ id: string }>(c, "select v.id from programme_version v join programme p on p.id = v.programme_id where p.client_id = $1 and p.active and v.status = 'draft'", [clientId]);
    if (d) await deleteVersion(c, d.id);
  });
}

/* ------------------------------ food targets ------------------------------ */

export interface DayTargets { proteinG: number; carbsG: number; fatG: number; daysPerWeek: number }
export interface Targets { training: DayTargets; rest: DayTargets }

export async function loadTargets(who: Who, clientId: string, c?: Tx): Promise<{ targets: Targets; version: number; since: string } | null> {
  const run = async (tx: Tx) => {
    const v = await one<{ id: string; version: number; since: string }>(tx, "select id, version, to_char(effective_from, 'YYYY-MM-DD') since from nutrition_target_version where client_id = $1 and status = 'published'", [clientId]);
    if (!v) return null;
    const rows = await all<{ day_type: string; protein_g: number; carbs_g: number; fat_g: number; days_per_week: number }>(tx, "select day_type, protein_g, carbs_g, fat_g, days_per_week from nutrition_day_target where version_id = $1", [v.id]);
    const get = (t: string): DayTargets => { const r = rows.find((x) => x.day_type === t); return { proteinG: r?.protein_g ?? 0, carbsG: r?.carbs_g ?? 0, fatG: r?.fat_g ?? 0, daysPerWeek: r?.days_per_week ?? 0 }; };
    return { targets: { training: get("training"), rest: get("rest") }, version: v.version, since: v.since };
  };
  return c ? run(c) : asUser(who, run);
}

export function targetProblems(t: Targets): string[] {
  const out: string[] = [];
  for (const [k, d] of Object.entries(t) as [string, DayTargets][]) {
    const label = k === "training" ? "Training day" : "Rest day";
    for (const [f, v] of [["Protein", d.proteinG], ["Carbs", d.carbsG], ["Fat", d.fatG]] as const) {
      if (!Number.isInteger(v) || v < 0 || v > 1000) out.push(`${label}: ${f.toLowerCase()} should be 0 to 1000g.`);
      else if (v % 5 !== 0) out.push(`${label}: ${f.toLowerCase()} goes in 5g steps.`);
    }
    if (!Number.isInteger(d.daysPerWeek) || d.daysPerWeek < 0 || d.daysPerWeek > 7) out.push(`${label}: days a week is 0 to 7.`);
  }
  if (t.training.daysPerWeek + t.rest.daysPerWeek !== 7) out.push("Training days and rest days should add up to 7.");
  return out;
}

export async function saveTargets(coach: Who, clientId: string, t: Targets, note = ""): Promise<{ ok: true } | { ok: false; error: string }> {
  const bad = targetProblems(t);
  if (bad.length) return { ok: false, error: bad[0]! };
  if (!isUuid(clientId)) return { ok: false, error: "No such client." };
  return asUser(coach, (c) => writeTargets(c, coach, clientId, t, note, true, "carry"));
}

/**
 * The targets write, in the caller's transaction. publish=false keeps them as the one draft (from a
 * template; clients never see a draft). `source` works as in writeProgramme. Check targetProblems first.
 */
export async function writeTargets(c: Tx, coach: Who, clientId: string, t: Targets, note: string, publish: boolean, source: string | null | "carry"): Promise<{ ok: true } | { ok: false; error: string }> {
  {
    if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return { ok: false, error: "No such client." };
    const src = source !== "carry" ? source
      : (await one<{ s: string | null }>(c, "select source_template_version_id s from nutrition_target_version where client_id = $1 and status = 'published'", [clientId]))?.s ?? null;
    if (!publish) await dropTargetDraft(c, clientId);
    const next = (await one<{ v: number }>(c, "select coalesce(max(version), 0) + 1 v from nutrition_target_version where client_id = $1", [clientId]))!.v;
    if (publish) await c.query("update nutrition_target_version set status = 'superseded' where client_id = $1 and status = 'published'", [clientId]);
    const vid = uuid();
    await c.query("insert into nutrition_target_version (id, client_id, version, status, effective_from, change_note, created_by, source_template_version_id) values ($1,$2,$3,$4::version_status,$5,$6,$7,$8)",
      [vid, clientId, next, publish ? "published" : "draft", londonDate(), note.slice(0, 200) || null, coach.userId, src]);
    for (const [k, d] of Object.entries(t) as [string, DayTargets][]) {
      await c.query("insert into nutrition_day_target (version_id, client_id, day_type, days_per_week, protein_g, carbs_g, fat_g) values ($1,$2,$3,$4,$5,$6,$7)", [vid, clientId, k, d.daysPerWeek, d.proteinG, d.carbsG, d.fatG]);
    }
    await audit(c, coach, clientId, publish ? "targets.publish" : "targets.draft", `v${next}`);
    return { ok: true };
  }
}

export async function dropTargetDraft(c: Tx, clientId: string) {
  const old = await one<{ id: string }>(c, "select id from nutrition_target_version where client_id = $1 and status = 'draft'", [clientId]);
  if (!old) return;
  await c.query("delete from nutrition_day_target where version_id = $1", [old.id]);
  await c.query("delete from nutrition_target_version where id = $1 and status = 'draft'", [old.id]);
}

/* ------------------------------ check-ins ------------------------------ */

export interface CheckinRow {
  id: string; clientId: string; clientName: string;
  /** what Rhys sees: the full name from an import, else the first name (clientName stays the first name) */
  clientFullName: string;
  dueOn: string; submittedAt: string; answers: Record<string, unknown>; template: CheckinTemplate;
  reply: string | null; reviewedAt: string | null;
  /** when Rhys replied, to the second (UTC ISO), for "All replied · 18:42" */
  repliedAt: string | null;
  photos: { id: string; slot: string; caption: string | null }[];
  /** the client's previous submitted check-in, for the change in number answers */
  prevDueOn: string | null; prevAnswers: Record<string, unknown> | null;
  /** the questions the previous one was asked (with Rhys's changes for them then), and its photos */
  prevTemplate: CheckinTemplate | null;
  prevPhotos: { id: string; slot: string; caption: string | null }[];
  /** what Rhys attached to his reply, as sent */
  extras: ReplyExtras | null;
}

/** Each check-in against the questions that client was asked: the tier's, less any Rhys took away, plus theirs. */
export async function listCheckins(coach: Who, opts: { clientId?: string; waitingOnly?: boolean; limit?: number; id?: string; compare?: string } = {}): Promise<CheckinRow[]> {
  const rows = await asUser(coach, (c) => all<CheckinRow & { tweak: QuestionTweak | null; prevTweak: QuestionTweak | null }>(c, `
    select k.id, k.client_id "clientId", cl.preferred_name "clientName", coalesce(cl.full_name, cl.preferred_name) "clientFullName", to_char(k.due_on, 'YYYY-MM-DD') "dueOn",
           to_char(k.submitted_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "submittedAt", k.answers, v.body template, k.tweak, k.coach_reply reply,
           to_char(k.reviewed_at, 'YYYY-MM-DD') "reviewedAt", to_char(k.reviewed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "repliedAt",
           coalesce((select json_agg(json_build_object('id', m.id, 'slot', coalesce(m.pose, 'extra'), 'caption', m.caption) order by m.created_at)
                       from media m where m.checkin_id = k.id and m.deleted_at is null), '[]') photos,
           to_char(prev.due_on, 'YYYY-MM-DD') "prevDueOn", prev.answers "prevAnswers", k.reply_extras extras,
           prev.template "prevTemplate", prev.tweak "prevTweak",
           case when prev.id is null then '[]'::json else coalesce((select json_agg(json_build_object('id', m.id, 'slot', coalesce(m.pose, 'extra'), 'caption', m.caption) order by m.created_at)
                       from media m where m.checkin_id = prev.id and m.deleted_at is null), '[]') end "prevPhotos"
      from checkin k join client cl on cl.id = k.client_id join checkin_template_version v on v.id = k.template_version_id
      left join lateral (select p.id, p.due_on, p.answers, p.tweak, pv.body template from checkin p join checkin_template_version pv on pv.id = p.template_version_id
                          where p.client_id = k.client_id and p.status = 'submitted' and p.due_on < k.due_on order by (p.id = $5::uuid) desc, p.due_on desc limit 1) prev on true
     where k.status = 'submitted' and ($1::uuid is null or k.client_id = $1) and ($4::uuid is null or k.id=$4) and (not $2 or k.coach_reply is null and k.reviewed_at is null)
     order by (k.coach_reply is null and k.reviewed_at is null) desc, k.submitted_at desc limit $3`, [opts.clientId && isUuid(opts.clientId) ? opts.clientId : null, !!opts.waitingOnly, opts.limit ?? 50, opts.id && isUuid(opts.id) ? opts.id : null, opts.compare && isUuid(opts.compare) ? opts.compare : null]));
  return rows.map(({ tweak, prevTweak, ...r }) => ({ ...r, template: mergeForm(r.template, tweak), prevTemplate: r.prevTemplate ? mergeForm(r.prevTemplate, prevTweak) : null }));
}

/**
 * `attach` and `loom` replace what's attached; leave both out to keep what's there (editing a sent
 * reply). A reply needs words, a Loom video, or both. The Loom link is checked here and again by
 * Postgres, and only its embed URL is kept.
 */
class FocusRefused extends Error {}
export async function replyToCheckin(coach: Who, checkinId: string, reply: string, attach?: ReplyAttach, loom?: string, voice?: Blob, focus?: FocusInput | null): Promise<{ ok: boolean; error?: string }> {
  const r = reply.trim();
  const agreed = focus ? checkFocus(focus) : null;
  if (agreed && !agreed.ok) return { ok: false, error: agreed.error };
  const video = loom?.trim() ? parseLoomUrl(loom) : null;
  if (loom?.trim() && !video) return { ok: false, error: LOOM_ERROR };
  if (r.length > 4000) return { ok: false, error: "That's a long one. Keep it under 4,000 characters." };
  if (!isUuid(checkinId)) return { ok: false, error: "No such check-in." };
  const note = voice ? await prepareNote(voice, checkinId) : null;
  if (voice && !note) return {ok:false,error:"Record a shorter note and try again."};
  if (note && !r) return {ok:false,error:"Include a short written takeaway."};
  const fresh = attach !== undefined || loom !== undefined || !!note;
  return asUser(coach, async (c) => {
    if (!r && !video) {
      // editing a sent video-only reply can leave the words empty
      const had = fresh ? null : await one(c, "select 1 from checkin where id = $1 and reply_extras ? 'loom' and not (reply_extras ? 'voice')", [checkinId]);
      if (!had) return { ok: false, error: "Write a reply or add a Loom video first." };
    }
    const built = attach ? await buildReplyExtras(c, checkinId, attach) : null;
    const extras = fresh ? (note || video ? {
      ...built, ...(video && {loom:video.embed}), ...(note && {voice:note.ref}),
    } : built) : undefined;
    const row = extras === undefined
      ? await one<{ client_id: string }>(c, "update checkin set coach_reply = $2, reviewed_at = now() where id = $1 and status = 'submitted' returning client_id", [checkinId, r])
      : await one<{ client_id: string }>(c, "update checkin set coach_reply = $2, reviewed_at = now(), reply_extras = $3 where id = $1 and status = 'submitted' and coach_reply is null returning client_id", [checkinId, r, extras]);
    if (!row) return { ok: false, error: "No such check-in." };
    if (focus !== undefined) {
      const wrong = await writeFocus(c, checkinId, row.client_id, focus);
      if (wrong) throw new FocusRefused(wrong); // nothing's saved: the reply waits with its focus
    }
    await audit(c, coach, row.client_id, "checkin.reply");
    await note?.write();
    return { ok: true };
  }).catch(async error => {
    await note?.discard();
    if (error instanceof FocusRefused) return { ok: false, error: error.message };
    throw error;
  });
}

/* ------------------------------ training log ------------------------------ */

export interface SessionRow {
  id: string; title: string; startedAt: string; finishedAt: string | null; status: string; notes: string | null; minutes: number | null;
  sets: { exercise: string; swappedFrom: string | null; type: string; loadKg: number | null; reps: number | null; rir: number | null; done: boolean }[];
}
export async function listSessions(who: Who, clientId: string, limit = 20): Promise<SessionRow[]> {
  if (!isUuid(clientId)) return [];
  return asUser(who, (c) => all<SessionRow>(c, `
    select s.id, s.title_snapshot title, to_char(s.started_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "startedAt", to_char(s.finished_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "finishedAt",
           s.status::text status, s.client_notes notes, s.adapted_minutes minutes,
           coalesce((select json_agg(json_build_object('exercise', e.name, 'swappedFrom', f.name, 'type', l.type, 'loadKg', l.load_kg::float, 'reps', l.reps, 'rir', l.rir::float, 'done', l.completed_at is not null) order by l.position)
                       from logged_set l join exercise e on e.id = l.exercise_id left join exercise f on f.id = l.substituted_from where l.session_id = s.id), '[]') sets
      from workout_session s where s.client_id = $1 order by s.started_at desc limit $2`, [clientId, limit]));
}

/* ------------------------------ tiers, check-in questions, habits ------------------------------ */

/** Rhys's setup in the shape the setup editor already uses. Tier ids are the database's. */
export async function loadSetup(coach: Who): Promise<{ setup: CoachSetup; clients: { id: string; name: string }[] }> {
  return asUser(coach, async (c) => {
    const tiers = await all<{ id: string; name: string; blurb: string }>(c, "select id, name, blurb from coaching_tier where archived_at is null order by sort, name");
    const ctv = await all<{ tier_id: string; version: number; status: string; body: CheckinTemplate; published_at: string | null }>(c, "select tier_id, version, status::text, body, to_char(published_at, 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') published_at from checkin_template_version where status in ('draft', 'published')");
    const hpv = await all<{ tier_id: string; version: number; status: string; body: HabitDef[]; published_at: string | null }>(c, "select tier_id, version, status::text, body, to_char(published_at, 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') published_at from habit_plan_version where status in ('draft', 'published')");
    const dqv = await all<{ tier_id: string; version: number; status: string; body: DailyQuestions; published_at: string | null }>(c, "select tier_id, version, status::text, body, to_char(published_at, 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') published_at from daily_question_version where status in ('draft', 'published')");
    const clients = await all<{ id: string; name: string; tier_id: string | null }>(c, "select id, preferred_name name, tier_id from client where status <> 'archived' order by preferred_name");
    const versioned = <T,>(rows: { tier_id: string; version: number; status: string; body: T; published_at: string | null }[], tier: string): Versioned<T> => {
      const p = rows.find((r) => r.tier_id === tier && r.status === "published");
      const d = rows.find((r) => r.tier_id === tier && r.status === "draft");
      return { published: p ? { version: p.version, publishedAt: p.published_at!, body: p.body } : null, draft: d ? d.body : null };
    };
    const plans: Record<string, TierPlan> = {};
    for (const t of tiers) plans[t.id] = { checkin: versioned(ctv, t.id), habits: versioned(hpv, t.id), daily: versioned(dqv, t.id) };
    return {
      setup: { tiers, plans, clientTier: Object.fromEntries(clients.filter((x) => x.tier_id).map((x) => [x.id, x.tier_id!])) },
      clients: clients.map(({ id, name }) => ({ id, name })),
    };
  });
}

/**
 * Saves the whole setup as the editor holds it. New tiers get database ids; a published version
 * number higher than the database's becomes a new live version (the old one is kept, superseded,
 * so check-ins already started stay readable).
 */
export async function saveSetup(coach: Who, next: CoachSetup): Promise<{ ok: true; idMap: Record<string, string> } | { ok: false; error: string }> {
  if (!next || !Array.isArray(next.tiers) || next.tiers.length > 12) return { ok: false, error: "That setup doesn't look right." };
  return asUser(coach, async (c) => {
    const existing = new Set((await all<{ id: string }>(c, "select id from coaching_tier where archived_at is null")).map((r) => r.id));
    const idMap: Record<string, string> = {};
    for (const [i, t] of next.tiers.entries()) {
      const name = String(t.name ?? "").trim().slice(0, 60) || `Tier ${i + 1}`;
      const blurb = String(t.blurb ?? "").slice(0, 300);
      if (isUuid(t.id) && existing.has(t.id)) {
        await c.query("update coaching_tier set name = $2, blurb = $3, sort = $4 where id = $1", [t.id, name, blurb, i]);
        idMap[t.id] = t.id;
      } else {
        const id = uuid();
        await c.query("insert into coaching_tier (id, coach_id, name, blurb, sort) values ($1,$2,$3,$4,$5)", [id, coach.userId, name, blurb, i]);
        idMap[t.id] = id;
      }
    }
    for (const id of existing) {
      if (!Object.values(idMap).includes(id)) {
        if (await one(c, "select 1 from client where tier_id = $1 and status <> 'archived'", [id])) return { ok: false, error: "Move the clients in that tier first." };
        await c.query("update coaching_tier set archived_at = now() where id = $1", [id]);
      }
    }
    for (const [oldId, plan] of Object.entries(next.plans ?? {})) {
      const tierId = idMap[oldId];
      if (!tierId) continue;
      if (await syncVersioned(c, "checkin_template_version", tierId, plan.checkin, validTemplate)) await pruneTierTweaks(c, "checkin", tierId, plan.checkin.published!.body);
      if (await syncVersioned(c, "habit_plan_version", tierId, plan.habits, validHabits)) await pruneTierTweaks(c, "habits", tierId, plan.habits.published!.body);
      // older editors (and old saved demo setups) have no daily part: leave what's there alone
      if (plan.daily) {
        const p = plan.daily.published;
        // what goes live is tidied here too: never "must answer", nothing filled in for them
        const daily = p && isDailyBody(p.body) ? { ...plan.daily, published: { ...p, body: tidyDaily(p.body) } } : plan.daily;
        await syncVersioned(c, "daily_question_version", tierId, daily, (b) => isDailyBody(b) && (b !== daily.published?.body || dailyProblems(b).length === 0));
      }
    }
    for (const [clientId, oldTier] of Object.entries(next.clientTier ?? {})) {
      const tierId = idMap[oldTier];
      if (tierId && isUuid(clientId)) await c.query("update client set tier_id = $2 where id = $1 and tier_id is distinct from $2", [clientId, tierId]);
    }
    return { ok: true, idMap };
  });
}

/** Returns true when a new version went live. */
async function syncVersioned<T>(c: Tx, table: "checkin_template_version" | "habit_plan_version" | "daily_question_version", tierId: string, v: Versioned<T>, valid: (b: unknown) => boolean): Promise<boolean> {
  const live = await one<{ version: number }>(c, `select version from ${table} where tier_id = $1 and status = 'published'`, [tierId]);
  let published = false;
  if (v.published && valid(v.published.body) && v.published.version > (live?.version ?? 0)) {
    published = true;
    await c.query(`update ${table} set status = 'superseded' where tier_id = $1 and status = 'published'`, [tierId]);
    await c.query(`delete from ${table} where tier_id = $1 and status = 'draft'`, [tierId]);
    const next = (await one<{ v: number }>(c, `select coalesce(max(version), 0) + 1 v from ${table} where tier_id = $1`, [tierId]))!.v;
    await c.query(`insert into ${table} (id, tier_id, version, status, body, published_at) values ($1,$2,$3,'published',$4,now())`, [uuid(), tierId, next, JSON.stringify(v.published.body)]);
  }
  await c.query(`delete from ${table} where tier_id = $1 and status = 'draft'`, [tierId]);
  if (v.draft && valid(v.draft)) {
    const next = (await one<{ v: number }>(c, `select coalesce(max(version), 0) + 1 v from ${table} where tier_id = $1`, [tierId]))!.v;
    await c.query(`insert into ${table} (id, tier_id, version, status, body) values ($1,$2,$3,'draft',$4)`, [uuid(), tierId, next, JSON.stringify(v.draft)]);
  }
  return published;
}

function validTemplate(b: unknown): boolean {
  const t = b as CheckinTemplate;
  return !!t && typeof t.title === "string" && Number.isInteger(t.dueDay) && t.dueDay >= 1 && t.dueDay <= 7 && Array.isArray(t.sections)
    && t.sections.every((s) => Array.isArray(s.questions) && s.questions.every((q) => typeof q.id === "string" && typeof q.label === "string" && ["number", "scale", "choice", "text"].includes(q.kind)))
    && !!t.photos && Array.isArray(t.photos.slots) && JSON.stringify(t).length < 100_000;
}
function validHabits(b: unknown): boolean {
  return Array.isArray(b) && b.length <= 12 && b.every((h: HabitDef) => typeof h.id === "string" && typeof h.label === "string" && (h.kind === "tick" || h.kind === "target" || h.kind === "log") && Array.isArray(h.days));
}
