import "server-only";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import { londonDate } from "../env";
import { blankProgramme, programmeProblems, type ProgrammeBody } from "@/domain/coaching/programme";
import {
  applyLine, cleanProgramme, cleanTargets, lineSignature, MAX_APPLY, programmeShapeProblem, sameProgramme, sameTargets, targetShapeProblem, templateMetaProblem, templateUsage,
  type ApplyLine, type ApplyMode, type ClientPlanFacts, type SourceRef, type TargetBody, type TemplateKind, type TemplateUsage,
} from "@/domain/coaching/templates";
import { dropTargetDraft, loadProgramme, readVersion, targetProblems, writeProgramme, writeTargets } from "./coach";

/**
 * Rhys's templates: programmes and food targets he writes once and gives to many clients.
 * Everything runs through asUser(coach). The template tables have a coach-only policy, so a
 * client can't read one, and every client an apply touches is looked up again under RLS.
 */

type Fail = { ok: false; error: string };
class Refused extends Error {}
const refusedOr = <T,>(p: Promise<T>): Promise<T | Fail> => p.catch((e) => { if (e instanceof Refused) return { ok: false as const, error: e.message }; throw e; });

const TABLE = { programme: "programme_template", targets: "target_template" } as const;
const VERSIONS = { programme: "programme_template_version", targets: "target_template_version" } as const;
const kindOk = (k: unknown): k is TemplateKind => k === "programme" || k === "targets";

export const STARTER_TARGETS: TargetBody = { training: { proteinG: 160, carbsG: 250, fatG: 70, daysPerWeek: 4 }, rest: { proteinG: 160, carbsG: 180, fatG: 70, daysPerWeek: 3 } };

export interface TemplateSummary {
  id: string; kind: TemplateKind; name: string; note: string; archived: boolean; hasDraft: boolean;
  version: number | null; savedAt: string | null;
  /** "4 workouts" or "Training day 2,590 kcal" */
  detail: string;
  usage: TemplateUsage;
}

const kcal = (d: TargetBody["training"]) => d.proteinG * 4 + d.carbsG * 4 + d.fatG * 9;
const detailOf = (kind: TemplateKind, body: unknown): string => {
  if (!body) return "Not saved yet";
  if (kind === "programme") { const n = (body as ProgrammeBody).workouts.length; return `${n} workout${n === 1 ? "" : "s"}`; }
  const t = body as TargetBody;
  return `${t.training.daysPerWeek} training days at ${kcal(t.training).toLocaleString("en-GB")} kcal, ${t.rest.daysPerWeek} rest days at ${kcal(t.rest).toLocaleString("en-GB")}`;
};

/* ------------------------------ what each client has now ------------------------------ */

async function sources<B>(c: Tx, kind: TemplateKind, ids: string[]): Promise<Map<string, SourceRef & { body: B }>> {
  if (!ids.length) return new Map();
  const rows = await all<{ id: string; template_id: string; name: string; version: number; body: B }>(c,
    `select v.id, v.template_id, t.name, v.version, v.body from ${VERSIONS[kind]} v join ${TABLE[kind]} t on t.id = v.template_id where v.id = any($1::uuid[])`, [ids]);
  return new Map(rows.map((r) => [r.id, { templateId: r.template_id, templateName: r.name, version: r.version, body: r.body }]));
}

async function clientsOf(c: Tx, only?: string[]) {
  return all<{ id: string; name: string; tier_id: string | null; tier_name: string | null }>(c, `
    select cl.id, cl.preferred_name name, cl.tier_id, t.name tier_name from client cl left join coaching_tier t on t.id = cl.tier_id
     where cl.status <> 'archived' and ($1::uuid[] is null or cl.id = any($1::uuid[])) order by lower(cl.preferred_name)`, [only ?? null]);
}

/** Every (or the listed) current client's programme: what's live, where it came from, and whether there's a draft. */
async function programmeFacts(c: Tx, only?: string[]): Promise<(ClientPlanFacts<ProgrammeBody> & { draftId: string | null })[]> {
  const people = await clientsOf(c, only);
  const vs = await all<{ id: string; client_id: string; version: number; status: string; src: string | null; name: string; time_fit: ProgrammeBody["timeFit"] }>(c, `
    select v.id, v.client_id, v.version, v.status::text status, v.source_template_version_id src, p.name, p.time_fit
      from programme_version v join programme p on p.id = v.programme_id and p.active
     where v.status in ('published', 'draft') and ($1::uuid[] is null or v.client_id = any($1::uuid[]))`, [only ?? null]);
  const src = await sources<ProgrammeBody>(c, "programme", [...new Set(vs.map((v) => v.src).filter((x): x is string => !!x))]);
  const out = [];
  for (const p of people) {
    const pub = vs.find((v) => v.client_id === p.id && v.status === "published");
    const dr = vs.find((v) => v.client_id === p.id && v.status === "draft");
    const s = pub?.src ? src.get(pub.src) ?? null : null;
    const ds = dr?.src ? src.get(dr.src) ?? null : null;
    out.push({
      clientId: p.id, name: p.name, tierId: p.tier_id, tierName: p.tier_name, draftId: dr?.id ?? null,
      // only a programme that came from a template needs reading in full, to see if it's been changed since
      published: pub ? { version: pub.version, label: `${pub.name}, v${pub.version}`, body: s ? await readVersion(c, pub.id, pub.name, pub.time_fit) : null, source: s && strip(s), sourceBody: s?.body ?? null } : null,
      draft: dr ? { source: ds && strip(ds) } : null,
    });
  }
  return out;
}
const strip = (s: SourceRef): SourceRef => ({ templateId: s.templateId, templateName: s.templateName, version: s.version });

async function readTargets(c: Tx, versionIds: string[]): Promise<Map<string, TargetBody>> {
  if (!versionIds.length) return new Map();
  const rows = await all<{ version_id: string; day_type: string; protein_g: number; carbs_g: number; fat_g: number; days_per_week: number }>(c,
    "select version_id, day_type, protein_g, carbs_g, fat_g, days_per_week from nutrition_day_target where version_id = any($1::uuid[])", [versionIds]);
  const out = new Map<string, TargetBody>();
  for (const id of versionIds) {
    const get = (t: string) => { const r = rows.find((x) => x.version_id === id && x.day_type === t); return { proteinG: r?.protein_g ?? 0, carbsG: r?.carbs_g ?? 0, fatG: r?.fat_g ?? 0, daysPerWeek: r?.days_per_week ?? 0 }; };
    out.set(id, { training: get("training"), rest: get("rest") });
  }
  return out;
}

async function targetFacts(c: Tx, only?: string[]): Promise<(ClientPlanFacts<TargetBody> & { draftId: string | null; draftBody: TargetBody | null })[]> {
  const people = await clientsOf(c, only);
  const vs = await all<{ id: string; client_id: string; version: number; status: string; src: string | null }>(c, `
    select id, client_id, version, status::text status, source_template_version_id src from nutrition_target_version
     where status in ('published', 'draft') and ($1::uuid[] is null or client_id = any($1::uuid[]))`, [only ?? null]);
  const src = await sources<TargetBody>(c, "targets", [...new Set(vs.map((v) => v.src).filter((x): x is string => !!x))]);
  const bodies = await readTargets(c, vs.map((v) => v.id));
  return people.map((p) => {
    const pub = vs.find((v) => v.client_id === p.id && v.status === "published");
    const dr = vs.find((v) => v.client_id === p.id && v.status === "draft");
    const s = pub?.src ? src.get(pub.src) ?? null : null;
    const ds = dr?.src ? src.get(dr.src) ?? null : null;
    return {
      clientId: p.id, name: p.name, tierId: p.tier_id, tierName: p.tier_name, draftId: dr?.id ?? null, draftBody: dr ? bodies.get(dr.id) ?? null : null,
      published: pub ? { version: pub.version, label: `their targets, v${pub.version}`, body: bodies.get(pub.id) ?? null, source: s && strip(s), sourceBody: s?.body ?? null } : null,
      draft: dr ? { source: ds && strip(ds) } : null,
    };
  });
}

/* ------------------------------ the list ------------------------------ */

async function summaries(c: Tx, kind: TemplateKind): Promise<TemplateSummary[]> {
  const rows = await all<{ id: string; name: string; note: string; archived: boolean; has_draft: boolean; version: number | null; body: unknown; saved_at: string | null }>(c, `
    select t.id, t.name, t.note, t.archived_at is not null archived, ${kind === "programme" ? "t.draft is not null" : "false"} has_draft,
           v.version, v.body, to_char(v.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') saved_at
      from ${TABLE[kind]} t
      left join lateral (select version, body, created_at from ${VERSIONS[kind]} x where x.template_id = t.id order by version desc limit 1) v on true
     order by (t.archived_at is not null), lower(t.name)`);
  const facts = kind === "programme" ? await programmeFacts(c) : await targetFacts(c);
  return rows.map((r) => ({
    id: r.id, kind, name: r.name, note: r.note, archived: r.archived, hasDraft: r.has_draft, version: r.version, savedAt: r.saved_at,
    detail: detailOf(kind, r.body),
    usage: kind === "programme"
      ? templateUsage(facts as ClientPlanFacts<ProgrammeBody>[], r.id, r.version ?? 0, sameProgramme)
      : templateUsage(facts as ClientPlanFacts<TargetBody>[], r.id, r.version ?? 0, sameTargets),
  }));
}

export async function listTemplates(coach: Who): Promise<{ programmes: TemplateSummary[]; targets: TemplateSummary[] }> {
  return asUser(coach, async (c) => ({ programmes: await summaries(c, "programme"), targets: await summaries(c, "targets") }));
}

/* ------------------------------ one template ------------------------------ */

export interface TemplatePage<B> {
  summary: TemplateSummary;
  body: B | null;
  draft: B | null;
  /** every current client, with what applying the latest version would do to them */
  lines: ApplyLine[];
  tiers: { id: string; name: string }[];
}

export async function getTemplate(coach: Who, kind: "programme", id: string): Promise<TemplatePage<ProgrammeBody> | null>;
export async function getTemplate(coach: Who, kind: "targets", id: string): Promise<TemplatePage<TargetBody> | null>;
export async function getTemplate(coach: Who, kind: TemplateKind, id: string): Promise<TemplatePage<ProgrammeBody | TargetBody> | null> {
  if (!kindOk(kind) || !isUuid(id)) return null;
  return asUser(coach, async (c) => {
    const t = await one<{ id: string; draft: ProgrammeBody | null }>(c, `select id, ${kind === "programme" ? "draft" : "null::jsonb draft"} from ${TABLE[kind]} where id = $1`, [id]);
    if (!t) return null;
    const summary = (await summaries(c, kind)).find((s) => s.id === id)!;
    const latest = await one<{ body: ProgrammeBody | TargetBody }>(c, `select body from ${VERSIONS[kind]} where template_id = $1 order by version desc limit 1`, [id]);
    const facts = kind === "programme" ? await programmeFacts(c) : await targetFacts(c);
    const v = summary.version ?? 0;
    const lines = kind === "programme"
      ? (facts as ClientPlanFacts<ProgrammeBody>[]).map((f) => applyLine(f, id, v, sameProgramme))
      : (facts as ClientPlanFacts<TargetBody>[]).map((f) => applyLine(f, id, v, sameTargets));
    const tiers = await all<{ id: string; name: string }>(c, "select id, name from coaching_tier where archived_at is null order by sort, name");
    return { summary, body: latest?.body ?? null, draft: t.draft, lines, tiers };
  });
}

/** Programme templates Rhys can start a client from: not archived, saved at least once. */
export async function templateChoices(coach: Who, kind: TemplateKind = "programme"): Promise<{ id: string; name: string; version: number }[]> {
  if (!kindOk(kind)) return [];
  return asUser(coach, (c) => all(c, `
    select t.id, t.name, max(v.version)::int version from ${TABLE[kind]} t join ${VERSIONS[kind]} v on v.template_id = t.id
     where t.archived_at is null group by t.id, t.name order by lower(t.name)`));
}

/* ------------------------------ writing templates ------------------------------ */

async function knownExercises(c: Tx) {
  return new Set((await all<{ id: string }>(c, "select id from exercise where archived_at is null")).map((r) => r.id));
}

async function insertTemplate(c: Tx, coach: Who, kind: TemplateKind, name: string, note: string, body: ProgrammeBody | TargetBody | null, draft: ProgrammeBody | null): Promise<string> {
  const id = uuid();
  if (kind === "programme") await c.query("insert into programme_template (id, coach_id, name, note, draft) values ($1,$2,$3,$4,$5)", [id, coach.userId, name, note, draft ? JSON.stringify(draft) : null]);
  else await c.query("insert into target_template (id, coach_id, name, note) values ($1,$2,$3,$4)", [id, coach.userId, name, note]);
  if (body) await c.query(`insert into ${VERSIONS[kind]} (id, template_id, coach_id, version, body) values ($1,$2,$3,1,$4)`, [uuid(), id, coach.userId, JSON.stringify(body)]);
  return id;
}

export async function createTemplate(coach: Who, kind: TemplateKind, input: { name: string; note?: string }): Promise<{ ok: true; id: string } | Fail> {
  if (coach.role !== "coach" || !kindOk(kind)) return { ok: false, error: "Only Rhys can make templates." };
  const bad = templateMetaProblem(input);
  if (bad) return { ok: false, error: bad };
  const name = input.name.trim(), note = (input.note ?? "").trim();
  return asUser(coach, async (c) => {
    // a new programme template starts as an empty draft; food targets start from sensible numbers Rhys changes
    const id = kind === "programme"
      ? await insertTemplate(c, coach, kind, name, note, null, { ...blankProgramme(), name })
      : await insertTemplate(c, coach, kind, name, note, STARTER_TARGETS, null);
    return { ok: true as const, id };
  });
}

export async function saveTemplateMeta(coach: Who, kind: TemplateKind, id: string, input: { name: string; note: string }): Promise<{ ok: true } | Fail> {
  if (!kindOk(kind) || !isUuid(id)) return { ok: false, error: "No such template." };
  const bad = templateMetaProblem(input);
  if (bad) return { ok: false, error: bad };
  return asUser(coach, async (c) => {
    const r = await c.query(`update ${TABLE[kind]} set name = $2, note = $3, updated_at = now() where id = $1`, [id, input.name.trim(), input.note.trim()]);
    return r.rowCount ? { ok: true as const } : { ok: false as const, error: "No such template." };
  });
}

/**
 * Rhys's edit to a programme template. asVersion=false keeps it as the template's one draft;
 * asVersion=true checks it like a client's programme and saves it as the next version (unless
 * nothing's changed since the last one). Clients only ever get a saved version, when Rhys applies it.
 */
export async function saveProgrammeTemplate(coach: Who, id: string, body: ProgrammeBody, asVersion: boolean): Promise<{ ok: true; version: number | null; unchanged?: boolean } | Fail> {
  if (!isUuid(id)) return { ok: false, error: "No such template." };
  const shape = programmeShapeProblem(body);
  if (shape) return { ok: false, error: shape };
  return asUser(coach, async (c) => {
    const t = await one<{ archived: boolean }>(c, "select archived_at is not null archived from programme_template where id = $1 for update", [id]);
    if (!t) return { ok: false as const, error: "No such template." };
    if (t.archived) return { ok: false as const, error: "Bring the template back before you change it." };
    if (!asVersion) {
      await c.query("update programme_template set draft = $2, updated_at = now() where id = $1", [id, JSON.stringify(body)]);
      return { ok: true as const, version: null };
    }
    const known = await knownExercises(c);
    const bad = programmeProblems(body, (x) => known.has(x));
    if (bad.length) return { ok: false as const, error: bad.join(" ") };
    const clean = cleanProgramme(body);
    const latest = await one<{ version: number; body: ProgrammeBody }>(c, "select version, body from programme_template_version where template_id = $1 order by version desc limit 1", [id]);
    await c.query("update programme_template set draft = null, updated_at = now() where id = $1", [id]);
    if (latest && sameProgramme(latest.body, clean)) return { ok: true as const, version: latest.version, unchanged: true };
    const next = (latest?.version ?? 0) + 1;
    await c.query("insert into programme_template_version (id, template_id, coach_id, version, body) values ($1,$2,$3,$4,$5)", [uuid(), id, coach.userId, next, JSON.stringify(clean)]);
    return { ok: true as const, version: next };
  });
}

export async function discardTemplateDraft(coach: Who, id: string): Promise<{ ok: boolean }> {
  if (!isUuid(id)) return { ok: false };
  return asUser(coach, async (c) => ({ ok: !!(await c.query("update programme_template set draft = null where id = $1", [id])).rowCount }));
}

export async function saveTargetTemplate(coach: Who, id: string, body: TargetBody): Promise<{ ok: true; version: number; unchanged?: boolean } | Fail> {
  if (!isUuid(id)) return { ok: false, error: "No such template." };
  const shape = targetShapeProblem(body);
  if (shape) return { ok: false, error: shape };
  const clean = cleanTargets(body);
  const bad = targetProblems(clean);
  if (bad.length) return { ok: false, error: bad[0]! };
  return asUser(coach, async (c) => {
    const t = await one<{ archived: boolean }>(c, "select archived_at is not null archived from target_template where id = $1 for update", [id]);
    if (!t) return { ok: false as const, error: "No such template." };
    if (t.archived) return { ok: false as const, error: "Bring the template back before you change it." };
    const latest = await one<{ version: number; body: TargetBody }>(c, "select version, body from target_template_version where template_id = $1 order by version desc limit 1", [id]);
    if (latest && sameTargets(latest.body, clean)) return { ok: true as const, version: latest.version, unchanged: true };
    const next = (latest?.version ?? 0) + 1;
    await c.query("insert into target_template_version (id, template_id, coach_id, version, body) values ($1,$2,$3,$4,$5)", [uuid(), id, coach.userId, next, JSON.stringify(clean)]);
    await c.query("update target_template set updated_at = now() where id = $1", [id]);
    return { ok: true as const, version: next };
  });
}

/** A copy to change, called "Copy of …", starting from the latest version (or the draft if it's never been saved). */
export async function duplicateTemplate(coach: Who, kind: TemplateKind, id: string): Promise<{ ok: true; id: string } | Fail> {
  if (!kindOk(kind) || !isUuid(id)) return { ok: false, error: "No such template." };
  return asUser(coach, async (c) => {
    const t = await one<{ name: string; note: string; draft: ProgrammeBody | null }>(c, `select name, note, ${kind === "programme" ? "draft" : "null::jsonb draft"} from ${TABLE[kind]} where id = $1`, [id]);
    if (!t) return { ok: false as const, error: "No such template." };
    const latest = await one<{ body: ProgrammeBody | TargetBody }>(c, `select body from ${VERSIONS[kind]} where template_id = $1 order by version desc limit 1`, [id]);
    const name = `Copy of ${t.name}`.slice(0, 80);
    const nid = await insertTemplate(c, coach, kind, name, t.note, latest?.body ?? null, latest ? null : t.draft);
    return { ok: true as const, id: nid };
  });
}

/** Archived templates drop off the list and can't be applied. Clients keep what they've got. */
export async function setTemplateArchived(coach: Who, kind: TemplateKind, id: string, archived: boolean): Promise<{ ok: boolean }> {
  if (!kindOk(kind) || !isUuid(id)) return { ok: false };
  return asUser(coach, async (c) => ({
    ok: !!(await c.query(`update ${TABLE[kind]} set archived_at = case when $2 then coalesce(archived_at, now()) else null end, updated_at = now() where id = $1`, [id, archived])).rowCount,
  }));
}

/* ------------------------------ applying ------------------------------ */

export interface ApplyInput {
  kind: TemplateKind; templateId: string;
  /** the version the preview was built on */
  version: number;
  clientIds: string[]; mode: ApplyMode;
  /** what the preview showed for each client (lineSignature) */
  expect: Record<string, string>;
}

/**
 * Gives a template's latest version to the chosen clients, all or none, in one transaction.
 * Each client is looked up again through RLS and has to look exactly as the preview showed.
 * In draft mode nothing changes for them until Rhys publishes each one; publishing replaces what
 * they had, and their old version stays in their history. Returns who got a published version.
 */
export async function applyTemplate(coach: Who, input: ApplyInput): Promise<{ ok: true; published: string[]; drafted: string[]; skipped: number } | Fail> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can do that." };
  const { kind, templateId, mode } = input ?? ({} as ApplyInput);
  if (!kindOk(kind) || !isUuid(templateId)) return { ok: false, error: "No such template." };
  if (mode !== "draft" && mode !== "publish") return { ok: false, error: "Pick draft or publish." };
  const ids = [...new Set(Array.isArray(input.clientIds) ? input.clientIds : [])];
  if (!ids.length) return { ok: false, error: "Pick at least one client." };
  if (ids.length > MAX_APPLY) return { ok: false, error: `Up to ${MAX_APPLY} clients at a time.` };
  if (!ids.every(isUuid)) return { ok: false, error: "One of those clients isn't yours." };
  const expect = input.expect && typeof input.expect === "object" ? input.expect : {};

  return refusedOr(asUser(coach, async (c) => {
    const t = await one<{ name: string; archived: boolean }>(c, `select name, archived_at is not null archived from ${TABLE[kind]} where id = $1 for update`, [templateId]);
    if (!t) throw new Refused("No such template.");
    if (t.archived) throw new Refused("That template's archived. Bring it back first.");
    const latest = await one<{ id: string; version: number; body: ProgrammeBody | TargetBody }>(c, `select id, version, body from ${VERSIONS[kind]} where template_id = $1 order by version desc limit 1`, [templateId]);
    if (!latest) throw new Refused("Save the template first.");
    if (latest.version !== input.version) throw new Refused(`The template's been saved as v${latest.version} since you looked. Check the list again.`);

    // the template has to be one Rhys could give to anyone today (an exercise may have been archived since)
    if (kind === "programme") {
      const known = await knownExercises(c);
      const bad = programmeProblems(latest.body as ProgrammeBody, (x) => known.has(x));
      if (bad.length) throw new Refused(`Fix the template first: ${bad.join(" ")}`);
    } else {
      const bad = targetProblems(latest.body as TargetBody);
      if (bad.length) throw new Refused(`Fix the template first: ${bad[0]}`);
    }

    const facts = kind === "programme" ? await programmeFacts(c, ids) : await targetFacts(c, ids);
    const lines = new Map<string, ApplyLine>();
    for (const f of facts) {
      lines.set(f.clientId, kind === "programme"
        ? applyLine(f as ClientPlanFacts<ProgrammeBody>, templateId, latest.version, sameProgramme)
        : applyLine(f as ClientPlanFacts<TargetBody>, templateId, latest.version, sameTargets));
    }
    const published: string[] = [], drafted: string[] = [];
    let skipped = 0;
    const note = `From ${t.name}, v${latest.version}`;
    for (const id of ids) {
      const l = lines.get(id);
      // RLS hides anyone who isn't Rhys's; archived clients aren't offered
      if (!l) throw new Refused("One of those clients isn't yours, or has been archived.");
      if (expect[id] !== lineSignature(l)) throw new Refused(`Something's changed for ${l.name} since you looked. Check the list again.`);
      if (l.skip) { skipped++; continue; }
      const r = kind === "programme"
        ? await writeProgramme(c, coach, id, latest.body as ProgrammeBody, mode === "publish", note, latest.id)
        : await writeTargets(c, coach, id, latest.body as TargetBody, note, mode === "publish", latest.id);
      if (!r.ok) throw new Refused(`${l.name}: ${r.error}`);
      (mode === "publish" ? published : drafted).push(id);
    }
    await c.query("insert into audit_log (actor_id, client_id, action, target) values ($1, null, $2, $3)",
      [coach.userId, `template.apply.${mode}`, `${kind}:${templateId}:v${latest.version}:${published.length + drafted.length}`]);
    return { ok: true as const, published, drafted, skipped };
  }));
}

/* ------------------------------ from a client's pages ------------------------------ */

/** Where a client's programme came from, for the line above the editor. */
export async function programmeOrigin(coach: Who, clientId: string): Promise<{
  published: { source: SourceRef; edited: boolean; latest: number } | null; draft: { id: string; source: SourceRef | null } | null;
} | null> {
  if (!isUuid(clientId)) return null;
  return asUser(coach, async (c) => {
    const [f] = await programmeFacts(c, [clientId]);
    if (!f) return null;
    const s = f.published?.source ?? null;
    const latest = s ? (await one<{ v: number }>(c, "select max(version)::int v from programme_template_version where template_id = $1", [s.templateId]))?.v ?? s.version : 0;
    return {
      published: s ? { source: s, edited: applyLine(f, s.templateId, latest, sameProgramme).editedSince, latest } : null,
      draft: f.draftId ? { id: f.draftId, source: f.draft?.source ?? null } : null,
    };
  });
}

/** Loads a template's latest version into the client's draft. Nothing changes for them until Rhys publishes. */
export async function startFromTemplate(coach: Who, clientId: string, templateId: string): Promise<{ ok: true; version: number } | Fail> {
  if (!isUuid(clientId) || !isUuid(templateId)) return { ok: false, error: "No such template." };
  return refusedOr(asUser(coach, async (c) => {
    const t = await one<{ name: string }>(c, "select name from programme_template where id = $1 and archived_at is null", [templateId]);
    const latest = t && await one<{ id: string; version: number; body: ProgrammeBody }>(c, "select id, version, body from programme_template_version where template_id = $1 order by version desc limit 1", [templateId]);
    if (!t || !latest) throw new Refused("That template hasn't been saved yet.");
    const r = await writeProgramme(c, coach, clientId, latest.body, false, `From ${t.name}, v${latest.version}`, latest.id);
    if (!r.ok) throw new Refused(r.error);
    return { ok: true as const, version: latest.version };
  }));
}

/** Copies a client's programme (what's live, or the draft if nothing is) into a new template, as v1. */
export async function saveClientAsTemplate(coach: Who, clientId: string, name: string): Promise<{ ok: true; id: string } | Fail> {
  if (!isUuid(clientId)) return { ok: false, error: "No such client." };
  const bad = templateMetaProblem({ name });
  if (bad) return { ok: false, error: bad };
  return asUser(coach, async (c) => {
    const p = await loadProgramme(coach, clientId, c);
    const body = p.published?.body ?? p.draft;
    if (!body) return { ok: false as const, error: "There's nothing to copy yet." };
    const known = await knownExercises(c);
    const ready = programmeProblems(body, (x) => known.has(x)).length === 0;
    const id = await insertTemplate(c, coach, "programme", name.trim(), "", ready ? cleanProgramme(body) : null, ready ? null : body);
    return { ok: true as const, id };
  });
}

/** The targets side of a client's overview: where the live ones came from, and a draft from a template waiting. */
export async function targetsOrigin(coach: Who, clientId: string): Promise<{
  published: { source: SourceRef; edited: boolean } | null; draft: { targets: TargetBody; source: SourceRef | null } | null;
} | null> {
  if (!isUuid(clientId)) return null;
  return asUser(coach, async (c) => {
    const [f] = await targetFacts(c, [clientId]);
    if (!f) return null;
    const s = f.published?.source ?? null;
    return {
      published: s ? { source: s, edited: applyLine(f, s.templateId, s.version, sameTargets).editedSince } : null,
      draft: f.draftBody ? { targets: f.draftBody, source: f.draft?.source ?? null } : null,
    };
  });
}

export async function publishTargetDraft(coach: Who, clientId: string): Promise<{ ok: true } | Fail> {
  if (!isUuid(clientId)) return { ok: false, error: "No such client." };
  return asUser(coach, async (c) => {
    const d = await one<{ id: string }>(c, "select id from nutrition_target_version where client_id = $1 and status = 'draft' for update", [clientId]);
    if (!d) return { ok: false as const, error: "There's no draft to publish." };
    await c.query("update nutrition_target_version set status = 'superseded' where client_id = $1 and status = 'published'", [clientId]);
    // it goes out as the newest version, even if Rhys published some by hand while it waited
    await c.query(`update nutrition_target_version set status = 'published', effective_from = $2,
      version = (select coalesce(max(version), 0) + 1 from nutrition_target_version where client_id = $1) where id = $3`, [clientId, londonDate(), d.id]);
    await c.query("insert into audit_log (actor_id, client_id, action) values ($1,$2,'targets.publish')", [coach.userId, clientId]);
    return { ok: true as const };
  });
}

export async function discardTargetDraft(coach: Who, clientId: string): Promise<{ ok: boolean }> {
  if (!isUuid(clientId)) return { ok: false };
  return asUser(coach, async (c) => { await dropTargetDraft(c, clientId); return { ok: true }; });
}
