import "server-only";
import { all, asUser, one, type Tx, type Who } from "../db";
import { isUuid, uuid } from "../crypto";
import type { CheckinTemplate } from "@/domain/coaching/plans";
import {
  cleanAnswers, currentTweak, EMPTY_TWEAK, intakeProblems, isIntake, isTweak, mergeForm, missingAnswers, pruneEdits, tidyIntake, tidyTweak, tweakProblems,
  type Answer, type HasSections, type IntakeBody, type QuestionTweak,
} from "@/domain/coaching/client-questions";

/**
 * Questions just for one client (taken away, reworded or added, on top of their tier's check-in or Rhys's Q&A), and the
 * Initial Q&A itself. Everything goes through asUser: Rhys reads and writes his own clients'
 * tweaks and asks for answers; a client reads their own tweak (merged on the server, so the
 * screen never shows it was changed for them) and writes their own answers.
 */

export type Which = "checkin" | "intake";
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const COLS: Record<Which, { hidden: string; extra: string; edits: string }> = {
  checkin: { hidden: "hidden", extra: "extra", edits: "edits" },
  intake: { hidden: "intake_hidden", extra: "intake_extra", edits: "intake_edits" },
};

/** A client's tweak for one form, or an empty one. RLS decides whose row can be read. */
export async function readTweak(c: Tx, clientId: string, which: Which): Promise<QuestionTweak> {
  const col = COLS[which];
  const r = await one<{ hidden: string[]; extra: QuestionTweak["extra"]; edits: QuestionTweak["edits"] }>(c,
    `select ${col.hidden} hidden, ${col.extra} extra, ${col.edits} edits from client_checkin_tweak where client_id = $1`, [clientId]);
  return r ? { hidden: r.hidden ?? [], extra: r.extra ?? null, edits: r.edits ?? {} } : EMPTY_TWEAK;
}

/* ------------------------------ Rhys: one client's questions ------------------------------ */

export type IntakeStatus = "none" | "not_asked" | "todo" | "started" | "done";
export interface ClientQuestions {
  checkin: { tierName: string | null; form: CheckinTemplate | null; tweak: QuestionTweak };
  intake: {
    form: IntakeBody | null;
    tweak: QuestionTweak;
    status: IntakeStatus;
    reopenedAt: string | null;
    /** the last answers they sent, against the questions they were asked then */
    sent: { form: HasSections; answers: Record<string, Answer>; submittedAt: string; version: number; current: boolean } | null;
  };
}

interface IntakeRow {
  v_id: string | null; v_body: IntakeBody | null;
  a_version: string | null; answers: Record<string, Answer> | null; draft: Record<string, Answer> | null; extra: QuestionTweak | null;
  submitted_at: string | null; reopened_at: string | null; asked: boolean; sent: boolean;
}

const INTAKE_ROW = `
  select v.id v_id, v.body v_body, a.version_id a_version, a.answers, a.draft, a.extra,
         to_char(a.submitted_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') submitted_at, to_char(a.reopened_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') reopened_at,
         (a.reopened_at is not null or exists (select 1 from onboarding_step s where s.kind = 'qa' and s.enabled and s.coach_id = cl.coach_id
                                                 and s.on_since is not null and cl.created_at >= s.on_since)) asked,
         coalesce(a.submitted_at is not null and (a.reopened_at is null or a.submitted_at >= a.reopened_at), false) sent
    from client cl
    left join intake_version v on v.coach_id = cl.coach_id and v.status = 'published'
    left join intake_answer a on a.client_id = cl.id
   where cl.id = $1`;

function statusOf(r: IntakeRow): IntakeStatus {
  if (!r.v_id) return "none";
  if (r.sent) return "done";
  if (!r.asked) return "not_asked";
  return r.draft && Object.keys(r.draft).length ? "started" : "todo";
}

export async function clientQuestions(coach: Who, clientId: string): Promise<ClientQuestions | null> {
  if (!isUuid(clientId)) return null;
  return asUser(coach, async (c) => {
    const cl = await one<{ tier_name: string | null; form: CheckinTemplate | null }>(c, `
      select t.name tier_name, v.body form from client cl left join coaching_tier t on t.id = cl.tier_id
        left join checkin_template_version v on v.tier_id = cl.tier_id and v.status = 'published' where cl.id = $1`, [clientId]);
    if (!cl) return null;
    const r = (await one<IntakeRow>(c, INTAKE_ROW, [clientId]))!;
    let sent: ClientQuestions["intake"]["sent"] = null;
    if (r.submitted_at && r.a_version && r.answers) {
      const v = await one<{ body: IntakeBody; version: number }>(c, "select body, version from intake_version where id = $1", [r.a_version]);
      if (v) sent = { form: mergeForm(v.body, r.extra), answers: r.answers, submittedAt: r.submitted_at, version: v.version, current: r.a_version === r.v_id };
    }
    return {
      checkin: { tierName: cl.tier_name, form: cl.form, tweak: currentTweak(cl.form, await readTweak(c, clientId, "checkin")) },
      intake: { form: r.v_body, tweak: currentTweak(r.v_body, await readTweak(c, clientId, "intake")), status: statusOf(r), reopenedAt: r.reopened_at, sent },
    };
  });
}

/** Rhys takes questions away from, or adds them to, one client's check-in or Q&A. */
export async function saveTweak(coach: Who, clientId: string, which: Which, input: unknown): Promise<Result> {
  if (coach.role !== "coach" || !isUuid(clientId)) return { ok: false, error: "No such client." };
  if (which !== "checkin" && which !== "intake") return { ok: false, error: "Unknown form." };
  if (!isTweak(input)) return { ok: false, error: "That doesn't look right. Reload and try again." };
  const tidy = tidyTweak(input);
  return asUser(coach, async (c) => {
    const form = which === "checkin"
      ? (await one<{ body: CheckinTemplate | null }>(c, `select v.body from client cl left join checkin_template_version v on v.tier_id = cl.tier_id and v.status = 'published' where cl.id = $1`, [clientId]))
      : (await one<{ body: IntakeBody | null }>(c, `select v.body from client cl left join intake_version v on v.coach_id = cl.coach_id and v.status = 'published' where cl.id = $1`, [clientId]));
    if (!form) return { ok: false, error: "No such client." };
    const t = pruneEdits(form.body, tidy);
    const problems = tweakProblems(form.body, t);
    if (problems.length) return { ok: false, error: problems[0]! };
    const col = COLS[which];
    await c.query(`insert into client_checkin_tweak (client_id, ${col.hidden}, ${col.extra}, ${col.edits}) values ($1, $2, $3, $4)
      on conflict (client_id) do update set ${col.hidden} = excluded.${col.hidden}, ${col.extra} = excluded.${col.extra}, ${col.edits} = excluded.${col.edits}, updated_at = now()`,
      [clientId, t.hidden, t.extra ? JSON.stringify(t.extra) : null, JSON.stringify(t.edits ?? {})]);
    await c.query("insert into audit_log (actor_id, client_id, action, target) values ($1,$2,$3,$4)",
      [coach.userId, clientId, `${which}.tweak`, `${t.hidden.length} hidden, ${Object.keys(t.edits ?? {}).length} reworded, ${t.extra?.questions.length ?? 0} added`]);
    return { ok: true };
  });
}

/** Rhys asks a client to answer the Q&A (again). Their last answers stay until they send new ones. */
export async function askIntake(coach: Who, clientId: string): Promise<Result> {
  if (coach.role !== "coach" || !isUuid(clientId)) return { ok: false, error: "No such client." };
  return asUser(coach, async (c) => {
    if (!(await one(c, "select 1 from client where id = $1", [clientId]))) return { ok: false, error: "No such client." };
    if (!(await one(c, "select 1 from intake_version where status = 'published'"))) return { ok: false, error: "Publish your Q&A first." };
    await c.query("insert into intake_answer (client_id, reopened_at) values ($1, now()) on conflict (client_id) do update set reopened_at = now()", [clientId]);
    await c.query("insert into audit_log (actor_id, client_id, action) values ($1,$2,'intake.ask')", [coach.userId, clientId]);
    return { ok: true };
  });
}

/* ------------------------------ Rhys: the Q&A itself ------------------------------ */

export interface IntakeState {
  published: { version: number; publishedAt: string; body: IntakeBody } | null;
  draft: IntakeBody | null;
  askOnJoin: boolean;
  answered: number;
}

export async function loadIntake(coach: Who): Promise<IntakeState> {
  return asUser(coach, async (c) => {
    const rows = await all<{ status: string; version: number; body: IntakeBody; published_at: string | null }>(c,
      "select status::text, version, body, to_char(published_at, 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') published_at from intake_version where status in ('draft', 'published')");
    const p = rows.find((r) => r.status === "published");
    const d = rows.find((r) => r.status === "draft");
    const step = await one<{ enabled: boolean }>(c, "select enabled from onboarding_step where kind = 'qa'");
    const answered = (await one<{ n: number }>(c, "select count(*)::int n from intake_answer where submitted_at is not null"))!.n;
    return { published: p ? { version: p.version, publishedAt: p.published_at!, body: p.body } : null, draft: d?.body ?? null, askOnJoin: !!step?.enabled, answered };
  });
}

/** Saves Rhys's edits as the draft. Edits that match what's live just drop the draft. */
export async function saveIntakeDraft(coach: Who, body: unknown): Promise<Result> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can change the Q&A." };
  if (!isIntake(body)) return { ok: false, error: "That doesn't look right. Reload and try again." };
  return asUser(coach, async (c) => {
    const live = await one<{ body: IntakeBody }>(c, "select body from intake_version where status = 'published'");
    if (live && JSON.stringify(live.body) === JSON.stringify(body)) {
      await c.query("delete from intake_version where status = 'draft'");
      return { ok: true };
    }
    const upd = await c.query("update intake_version set body = $1 where status = 'draft'", [JSON.stringify(body)]);
    if (!upd.rowCount) {
      const next = (await one<{ v: number }>(c, "select coalesce(max(version), 0) + 1 v from intake_version"))!.v;
      await c.query("insert into intake_version (id, coach_id, version, status, body) values ($1,$2,$3,'draft',$4)", [uuid(), coach.userId, next, JSON.stringify(body)]);
    }
    return { ok: true };
  });
}

export async function publishIntake(coach: Who): Promise<Result<{ version: number }>> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can change the Q&A." };
  return asUser(coach, async (c) => {
    const d = await one<{ id: string; version: number; body: IntakeBody }>(c, "select id, version, body from intake_version where status = 'draft'");
    if (!d) return { ok: false, error: "Nothing new to publish." };
    const body = tidyIntake(d.body);
    const problems = intakeProblems(body);
    if (problems.length) return { ok: false, error: problems[0]! };
    await c.query("update intake_version set status = 'superseded' where status = 'published'");
    await c.query("update intake_version set status = 'published', published_at = now(), body = $2 where id = $1", [d.id, JSON.stringify(body)]);
    return { ok: true, version: d.version };
  });
}

export async function discardIntakeDraft(coach: Who): Promise<void> {
  await asUser(coach, (c) => c.query("delete from intake_version where status = 'draft'"));
}

/** The Q&A as a step for new clients: anyone Rhys adds after switching it on is asked. */
export async function setAskOnJoin(coach: Who, on: boolean): Promise<Result> {
  if (coach.role !== "coach") return { ok: false, error: "Only Rhys can change this." };
  return asUser(coach, async (c) => {
    const upd = await c.query("update onboarding_step set enabled = $1, on_since = case when $1 and not enabled then now() else on_since end where kind = 'qa'", [on]);
    if (!upd.rowCount && on) {
      const pos = (await one<{ p: number }>(c, "select coalesce(max(position), 0) + 1 p from onboarding_step"))!.p;
      await c.query("insert into onboarding_step (id, coach_id, position, kind, title, body, enabled, on_since) values ($1,$2,$3,'qa','Answer a few questions','',true,now())",
        [uuid(), coach.userId, pos]);
    }
    return { ok: true };
  });
}

/* ------------------------------ the client's side ------------------------------ */

type Me = Who & { clientId: string };

export interface MyIntake {
  status: IntakeStatus;
  form: IntakeBody | null;
  /** saved part-way, or what they sent last time (so asking again doesn't start from blank) */
  answers: Record<string, Answer>;
  submittedAt: string | null;
}

async function readMine(c: Tx, me: Me): Promise<{ r: IntakeRow; form: IntakeBody | null }> {
  const r = (await one<IntakeRow>(c, INTAKE_ROW, [me.clientId]))!;
  return { r, form: r.v_body ? mergeForm(r.v_body, currentTweak(r.v_body, await readTweak(c, me.clientId, "intake"))) : null };
}

export async function myIntake(me: Me): Promise<MyIntake> {
  return asUser(me, async (c) => {
    const { r, form } = await readMine(c, me);
    const status = statusOf(r);
    return { status, form, answers: r.draft ?? r.answers ?? {}, submittedAt: r.submitted_at };
  });
}

/** Whether Today should show "Answer Rhys's questions". */
export async function intakePending(me: Me): Promise<boolean> {
  return asUser(me, async (c) => {
    const r = await one<IntakeRow>(c, INTAKE_ROW, [me.clientId]);
    return !!r && (statusOf(r) === "todo" || statusOf(r) === "started");
  });
}

/**
 * Saves the client's answers part-way, or sends them. Only answers to questions on their form
 * are kept. Sending needs every required one. Returns whether Rhys should hear about it.
 */
export async function saveMyIntake(me: Me, input: unknown, send: boolean): Promise<Result<{ sent: boolean }>> {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : null;
  if (!raw || Object.keys(raw).length > 80) return { ok: false, error: "That doesn't look right. Reload and try again." };
  return asUser(me, async (c) => {
    const { r, form } = await readMine(c, me);
    const status = statusOf(r);
    if (!form || !r.v_id || (status !== "todo" && status !== "started")) return { ok: false, error: "Rhys hasn't asked for these. Nothing to send." };
    const answers = cleanAnswers(form, raw);
    if (!send) {
      await c.query(`insert into intake_answer (client_id, draft) values ($1, $2) on conflict (client_id) do update set draft = excluded.draft`, [me.clientId, JSON.stringify(answers)]);
      return { ok: true, sent: false };
    }
    const missing = missingAnswers(form, answers);
    if (missing.length) return { ok: false, error: `Fill in "${missing[0]!.label}" first.` };
    const snapshot = currentTweak(r.v_body, await readTweak(c, me.clientId, "intake"));
    await c.query(`insert into intake_answer (client_id, version_id, answers, extra, draft, submitted_at) values ($1, $2, $3, $4, null, now())
      on conflict (client_id) do update set version_id = excluded.version_id, answers = excluded.answers, extra = excluded.extra, draft = null, submitted_at = now()`,
      [me.clientId, r.v_id, JSON.stringify(answers), JSON.stringify(snapshot)]);
    return { ok: true, sent: true };
  });
}
