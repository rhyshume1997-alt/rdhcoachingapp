"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./onboarding.css";
import "./automations.css";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { fmtDate } from "@/lib/dates";
import { BackLink } from "@/components/ui/BackLink";
import { activityWords, PRIVATE_PREVIEW } from "@/domain/coaching/coach-alerts";
import {
  ACTIVITY_SWITCHES, automationProblems, clientAutomations, coachAlerts, coachAutomations, coachDigest, DEFAULT_QUIET, effectiveAutomations, fill, MAX_PER_DAY, META, PLACEHOLDERS, previewWeek, ruleText,
  type Automation, type AutomationId, type ClientFacts, type CoachAutomationId, type CoachFacts, type Placeholder, type Reminder,
} from "@/domain/coaching/automations";

export type AutoTab = "clients" | "messages" | "you";

const EXAMPLE: Record<Placeholder, string> = { first: "Jamie", day: "Sunday", minutes: "6", session: "Upper 3", step: "Have a look round", left: "3", what: "meal plan", count: "3 people", when: "Tue 16 Dec, 14:00", reaction: "Love this" };
const dayLabel = (iso: string) => fmtDate(iso, "day");
const CHANNEL: Record<Reminder["channel"], string> = { push: "Notification", email: "Email (no notifications on)", inbox: "In the app" };

export interface CoachAutomationsViewProps {
  tab: AutoTab;
  onTab: (t: AutoTab) => void;
  autos: Automation[];
  patch: (id: AutomationId, p: Partial<Automation>) => void;
  hydrated: boolean;
  today: string;
  clients: { id: string; name: string }[];
  clientId: string;
  onPick: (id: string) => void;
  /** facts for the picked client, for the week preview */
  facts: ClientFacts | null;
  /** extra lines under the preview (live: training days, notifications on or not) */
  factsNote?: ReactNode;
  coachFacts: CoachFacts[];
  clientHref: (id: string, lines: string[]) => string;
  /** demo only: the coach rail (live pages already sit inside Rhys's layout) */
  rail?: ReactNode;
  headerAction?: ReactNode;
  /** the page title and the line above it (live calls it Reminders, to match Rhys's rail) */
  title?: string;
  eyebrow?: string;
  /** live: the way back to Set up, top left */
  back?: { href: string; label: string };
  /** under the header: live says whether push and email are set up on the server */
  notice?: ReactNode;
  /** on the "To you" tab: Rhys's own phone */
  phone?: ReactNode;
  /** live only: the automatic messages in Rhys's words, on a tab of their own */
  messages?: ReactNode;
  toast: string | null;
}

/** Rhys decides what goes out on its own, when, and in what words. Shared by demo and live. */
export function CoachAutomationsView(p: CoachAutomationsViewProps) {
  const body = (
    <>
      <div className="mh">
        <div>
          {p.back && <BackLink href={p.back.href} label={p.back.label} className="mh-back" />}
          <div className="label">{p.eyebrow ?? "Reminders"}</div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>{p.title ?? "Automations"}</h1>
          <div className="sub">What goes out without you lifting a finger. You pick what, when and the words. A few rules always apply, whatever&apos;s switched on.</div>
        </div>
        {p.headerAction && <div className="mh-act">{p.headerAction}</div>}
      </div>
      {p.notice}
      <div className="cs-tabs" role="tablist">
        <button role="tab" aria-selected={p.tab === "clients"} onClick={() => p.onTab("clients")}>To clients</button>
        {p.messages && <button role="tab" aria-selected={p.tab === "messages"} onClick={() => p.onTab("messages")}>Automatic messages</button>}
        <button role="tab" aria-selected={p.tab === "you"} onClick={() => p.onTab("you")}>To you</button>
      </div>
      {!p.hydrated ? <div style={{ minHeight: 400 }} /> : p.tab === "messages" && p.messages ? p.messages : p.tab !== "you" ? <ToClients {...p} /> : <ToYou {...p} />}
    </>
  );
  const toast = (
    <AnimatePresence>
      {p.toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{p.toast}</motion.div>}
    </AnimatePresence>
  );
  // the demo brings its own rail; live sits inside Rhys's layout, which already has one
  return p.rail ? (
    <div className="cw cs cu co au">{p.rail}<main className="main">{body}</main>{toast}</div>
  ) : (
    <div className="cs cu co au">{body}{toast}</div>
  );
}

function ToClients({ autos, patch, messages, clients, clientId, onPick, facts, factsNote, today }: CoachAutomationsViewProps) {
  const mine = clientAutomations(autos).filter((a) => a.id !== "auto_rhys" || messages);
  const client = clients.find((c) => c.id === clientId) ?? clients[0];
  const week = facts ? previewWeek(effectiveAutomations(autos), facts, today) : [];
  const byDay = Object.entries(week.reduce<Record<string, Reminder[]>>((m, r) => ((m[r.date] ??= []).push(r), m), {}));
  return (
    <div className="au-cols">
      <div>
        <h2 className="label au-h">On a schedule</h2>
        <ul className="au-list">{mine.filter((a) => META[a.id].when === "scheduled").map((a) => <Row key={a.id} a={a} patch={patch} />)}</ul>
        <h2 className="label au-h">When you do something</h2>
        <ul className="au-list">{mine.filter((a) => META[a.id].when === "event").map((a) => <Row key={a.id} a={a} patch={patch} />)}</ul>
      </div>
      <aside className="au-side">
        <section className="au-box" aria-label="Rules that always apply">
          <div className="label">Always, whatever&apos;s on</div>
          <ul className="au-rules">
            <li>At most {MAX_PER_DAY} reminders a day each. Check-in ones go first. What you send yourself doesn&apos;t count.</li>
            <li>Nothing in their quiet hours ({DEFAULT_QUIET.from}–{DEFAULT_QUIET.to} unless they change it). It&apos;s dropped, not saved up.</li>
            <li>Never on a rest day for training. Never asks for extra sessions.</li>
            <li>Paused clients get nothing. People still setting up only get the Start here nudge.</li>
            <li>No weights, food or check-in answers in the words. They show on the lock screen.</li>
            <li>Clients can turn any of these off except check-in day.</li>
          </ul>
        </section>
        {client && facts ? (
          <section className="au-box" aria-label={`What ${facts.first} gets this week`}>
            <div className="au-pick">
              <span className="label">Next 7 days for</span>
              <select aria-label="Client" value={client.id} onChange={(e) => onPick(e.target.value)}>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {!facts.joined ? (
              <p className="t-s muted">Nothing yet. {facts.first} hasn&apos;t joined, so the only thing that goes is the invite you send.</p>
            ) : facts.status === "paused" ? (
              <p className="t-s muted">Paused, so nothing goes out on its own. Your own messages still get through.</p>
            ) : byDay.length === 0 ? (
              <p className="t-s muted">Nothing scheduled this week.</p>
            ) : (
              <ol className="au-week">
                {byDay.map(([d, rs]) => (
                  <li key={d}>
                    <div className="t-xs dim au-d">{dayLabel(d)}</div>
                    {rs.map((r) => (
                      <div key={r.key} className="au-wr">
                        <span className="num t-xs">{r.at}</span>
                        <span><b>{r.title}</b><span className="t-xs muted" style={{ display: "block" }}>{r.body}</span><span className="t-xs dim">{CHANNEL[r.channel]}</span></span>
                      </div>
                    ))}
                  </li>
                ))}
              </ol>
            )}
            {facts.onboarding && <p className="t-xs dim" style={{ marginTop: 8 }}>{facts.first} is still on Start here, so it&apos;s just the nudge until that&apos;s done.</p>}
            {factsNote}
          </section>
        ) : (
          <section className="au-box"><p className="t-s muted">Add a client to see what they&apos;d get.</p></section>
        )}
      </aside>
    </div>
  );
}

export function Row({ a, patch }: { a: Automation; patch: (id: AutomationId, p: Partial<Automation>) => void }) {
  const { emit } = useFeedback();
  const [open, setOpen] = useState(false);
  const m = META[a.id];
  const problems = automationProblems(a);
  const coach = m.audience === "coach";
  const editsWords = !coach || a.id === "coach_digest";
  return (
    <li className={`au-row${a.on ? "" : " off"}`}>
      <div className="au-head">
        <label className="cs-check"><input type="checkbox" checked={a.on} onChange={(e) => { emit("selection"); patch(a.id, { on: e.target.checked }); }} aria-label={a.id === "coach_private" ? m.name : `Send "${m.name}"`} /></label>
        <div>
          <b>{m.name}</b>{m.required && <><br /><span className="au-tag">Clients can&apos;t turn this off</span></>}
          <div className="t-xs muted">{ruleText(a)}</div>
          {problems.length > 0 && !open && <div className="t-xs au-bad">Needs a look, so it&apos;s held back</div>}
        </div>
        {coach && a.days !== undefined && !editsWords ? (
          <label className="cs-field inline au-days"><span>Days</span><input type="number" min={1} max={30} value={a.days} onChange={(e) => patch(a.id, { days: Number(e.target.value) })} aria-label={`${m.name}: days`} /></label>
        ) : editsWords ? (
          <button className="btn btn-line btn-sm" aria-expanded={open} aria-label={`${open ? "Done with" : "Edit"} ${m.name}`} onClick={() => setOpen((v) => !v)}>{open ? "Done" : "Edit"}</button>
        ) : <span />}
      </div>
      {open && editsWords && (
        <div className="au-edit">
          <div className="au-fields">
            {a.time !== undefined && <label className="cs-field"><span>Time</span><input type="time" value={a.time} onChange={(e) => patch(a.id, { time: e.target.value })} aria-label={`${m.name}: time`} /></label>}
            {a.days !== undefined && <label className="cs-field"><span>After how many quiet days</span><input type="number" min={1} max={30} value={a.days} onChange={(e) => patch(a.id, { days: Number(e.target.value) })} /></label>}
            <label className="cs-field wide"><span>Title ({a.title.length}/40)</span><input value={a.title} onChange={(e) => patch(a.id, { title: e.target.value })} aria-label={`${m.name}: title`} /></label>
            <label className="cs-field wide"><span>Line under it ({a.body.length}/120)</span><textarea rows={2} value={a.body} onChange={(e) => patch(a.id, { body: e.target.value })} aria-label={`${m.name}: words`} style={{ padding: 10 }} /></label>
            {m.placeholders.length > 0 && (
              <p className="t-xs dim wide" style={{ margin: 0 }}>You can use {m.placeholders.map((p, i) => <span key={p}>{i ? ", " : ""}<code>{`{${p}}`}</code> ({PLACEHOLDERS[p]})</span>)}.</p>
            )}
            {!coach && (
              <label className="wide au-email"><input type="checkbox" checked={a.emailIfNoPush} onChange={(e) => patch(a.id, { emailIfNoPush: e.target.checked })} /><span>Email it if they haven&apos;t turned on notifications</span></label>
            )}
            {problems.length > 0 && <ul className="cu-problems wide" role="alert">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          </div>
          <Lock title={fill(a.title, EXAMPLE)} body={fill(a.body, EXAMPLE)} />
        </div>
      )}
    </li>
  );
}

export function Lock({ title, body, example = true }: { title: string; body: string; example?: boolean }) {
  return (
    <figure className="au-lock" aria-label="How it looks on a lock screen">
      <div className="au-lh"><span className="au-app">RDH</span><span>RDH Coaching</span><span className="dim">now</span></div>
      <div className="au-lt">{title || "Title"}</div>
      <div className="au-lb">{body}</div>
      {example && <figcaption className="t-xs dim">On a lock screen, with Jamie as the example</figcaption>}
    </figure>
  );
}

function ToYou({ autos, patch, coachFacts, today, clientHref, phone }: CoachAutomationsViewProps) {
  const mine = coachAutomations(autos);
  const live = effectiveAutomations(autos);
  const alerts = coachAlerts(live, coachFacts, today);
  const digest = coachDigest(live, alerts);
  const people = Object.values(alerts.reduce<Record<string, { id: string; name: string; lines: string[] }>>((m, x) => {
    (m[x.clientId] ??= { id: x.clientId, name: x.name, lines: [] }).lines.push(x.text);
    return m;
  }, {}));
  return (
    <div className="au-cols">
      <div>
        <p className="t-s muted" style={{ margin: "14px 0 0" }}>One notification a morning with everyone who needs you, never one per client. Bookings and goal suggestions come as they happen, never in quiet hours.</p>
        <ul className="au-list">{mine.filter((a) => !ACTIVITY_SWITCHES.includes(a.id as CoachAutomationId) && a.id !== "coach_private").map((a) => <Row key={a.id} a={a} patch={patch} />)}</ul>
        <h2 className="label au-h">Who did what</h2>
        <p className="t-s muted" style={{ margin: "0 0 8px" }}>These buzz with their name and what they did. Switch one off and it still goes in Activity.</p>
        <ul className="au-list">{[...ACTIVITY_SWITCHES, "coach_private" as const].map((id) => mine.find((a) => a.id === id)!).filter(Boolean).map((a) => <Row key={a.id} a={a} patch={patch} />)}</ul>
      </div>
      <aside className="au-side">
        {phone}
        <section className="au-box" aria-label="How an alert looks">
          <div className="label">How an alert looks</div>
          <Lock {...(autos.find((a) => a.id === "coach_private")?.on ? PRIVATE_PREVIEW : activityWords("Sam", { kind: "session_done", workout: "Upper A", day: today }, today))} example={false} />
          <p className="t-xs dim" style={{ margin: "10px 0 0" }}>Sam&apos;s made up. Weights, food and answers never show.</p>
        </section>
        <section className="au-box" aria-label="This morning's list">
          <div className="label">This morning&apos;s list</div>
          {digest ? <Lock title={digest.title} body={digest.body} example={false} /> : <p className="t-s muted">Nobody needs you this morning, so nothing goes.</p>}
          <ul className="au-people">
            {people.map((x) => (
              <li key={x.id}>
                <Link href={clientHref(x.id, x.lines)}><b>{x.name}</b></Link>
                {x.lines.map((l) => <span key={l} className="t-xs muted">{l}</span>)}
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}
