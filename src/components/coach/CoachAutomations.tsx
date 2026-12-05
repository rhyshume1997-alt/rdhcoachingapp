"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import "./coach.css";
import "./setup.css";
import "./updates.css";
import "./onboarding.css";
import "./automations.css";
import { CoachRail } from "./CoachRail";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import {
  automationProblems, clientAutomations, coachAlerts, coachAutomations, coachDigest, DEFAULT_QUIET, fill, MAX_PER_DAY, META, PLACEHOLDERS, previewWeek, ruleText,
  type Automation, type AutomationId, type Placeholder, type Reminder,
} from "@/domain/coaching/automations";
import { coachClients } from "@/prototype/fixtures";
import { clientFacts, coachFacts, DEMO_NOW, effective, resetAutomations, useAutomations } from "@/prototype/automations-store";
import { useOnboarding } from "@/prototype/onboarding-store";
import { useCoachSetup } from "@/prototype/setup-store";

export type AutoTab = "clients" | "you";

const EXAMPLE: Record<Placeholder, string> = { first: "Jamie", day: "Sunday", minutes: "6", session: "Upper 3", step: "Have a look round", left: "3", what: "meal plan", count: "3 people" };
const dayLabel = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const CHANNEL: Record<Reminder["channel"], string> = { push: "Notification", email: "Email (no notifications on)", inbox: "In the app" };

/** Rhys decides what goes out on its own, when, and in what words. */
export function CoachAutomations({ tab, clientId }: { tab: AutoTab; clientId: string }) {
  const router = useRouter();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((x) => (x === t ? null : x)), 2600); };
  const go = (t: AutoTab, c = clientId) => router.replace(`/coach/automations?tab=${t}&client=${c}`);
  return (
    <div className="cw cs cu co au">
      <CoachRail current="automations" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Reminders</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Automations</h1>
            <div className="sub">What goes out without you lifting a finger. You pick what, when and the words. A few rules always apply, whatever&apos;s switched on.</div>
          </div>
          <button className="btn btn-ghost t-xs" onClick={() => { resetAutomations(); flash("Demo reset"); }}>Reset demo</button>
        </div>
        <div className="cs-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "clients"} onClick={() => go("clients")}>To clients</button>
          <button role="tab" aria-selected={tab === "you"} onClick={() => go("you")}>To you</button>
        </div>
        {tab === "clients" ? <ToClients clientId={clientId} onPick={(c) => go("clients", c)} /> : <ToYou />}
      </main>
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

function useEdit() {
  const [autos, setAutos, hydrated] = useAutomations();
  const patch = (id: AutomationId, p: Partial<Automation>) => setAutos((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
  return { autos, patch, hydrated };
}

function ToClients({ clientId, onPick }: { clientId: string; onPick: (c: string) => void }) {
  const { autos, patch, hydrated } = useEdit();
  const [setup] = useCoachSetup();
  const [onb] = useOnboarding();
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const mine = clientAutomations(autos);
  const client = coachClients.find((c) => c.id === clientId) ?? coachClients[0]!;
  const facts = clientFacts(client.id, setup, onb);
  const week = previewWeek(effective(autos), facts, DEMO_NOW.date);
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
        <section className="au-box" aria-label={`What ${client.name.split(" ")[0]} gets this week`}>
          <div className="au-pick">
            <span className="label">Next 7 days for</span>
            <select aria-label="Client" value={client.id} onChange={(e) => onPick(e.target.value)}>
              {coachClients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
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
        </section>
      </aside>
    </div>
  );
}

function Row({ a, patch }: { a: Automation; patch: (id: AutomationId, p: Partial<Automation>) => void }) {
  const { emit } = useFeedback();
  const [open, setOpen] = useState(false);
  const m = META[a.id];
  const problems = automationProblems(a);
  const coach = m.audience === "coach";
  const editsWords = !coach || a.id === "coach_digest";
  return (
    <li className={`au-row${a.on ? "" : " off"}`}>
      <div className="au-head">
        <label className="cs-check"><input type="checkbox" checked={a.on} onChange={(e) => { emit("selection"); patch(a.id, { on: e.target.checked }); }} aria-label={`Send "${m.name}"`} /></label>
        <div>
          <b>{m.name}</b>{m.required && <><br /><span className="au-tag">Clients can&apos;t turn this off</span></>}
          <div className="t-xs muted">{ruleText(a)}</div>
          {problems.length > 0 && !open && <div className="t-xs au-bad">Needs a look, so it&apos;s held back</div>}
        </div>
        {coach && a.days !== undefined && !editsWords ? (
          <label className="cs-field inline au-days"><span>Days</span><input type="number" min={1} max={30} value={a.days} onChange={(e) => patch(a.id, { days: Number(e.target.value) })} aria-label={`${m.name}: days`} /></label>
        ) : editsWords ? (
          <button className="btn btn-line t-xs" aria-expanded={open} aria-label={`${open ? "Done with" : "Edit"} ${m.name}`} onClick={() => setOpen((v) => !v)}>{open ? "Done" : "Edit"}</button>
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

function Lock({ title, body, example = true }: { title: string; body: string; example?: boolean }) {
  return (
    <figure className="au-lock" aria-label="How it looks on a lock screen">
      <div className="au-lh"><span className="au-app">RDH</span><span>RDH Coaching</span><span className="dim">now</span></div>
      <div className="au-lt">{title || "Title"}</div>
      <div className="au-lb">{body}</div>
      {example && <figcaption className="t-xs dim">On a lock screen, with Jamie as the example</figcaption>}
    </figure>
  );
}

function ToYou() {
  const { autos, patch, hydrated } = useEdit();
  const [setup] = useCoachSetup();
  const [onb] = useOnboarding();
  if (!hydrated) return <div style={{ minHeight: 400 }} />;
  const alerts = coachAlerts(effective(autos), coachFacts(setup, onb), DEMO_NOW.date);
  const digest = coachDigest(effective(autos), alerts);
  const people = Object.values(alerts.reduce<Record<string, { id: string; name: string; lines: string[] }>>((m, x) => {
    (m[x.clientId] ??= { id: x.clientId, name: x.name, lines: [] }).lines.push(x.text);
    return m;
  }, {}));
  return (
    <div className="au-cols">
      <div>
        <p className="t-s muted" style={{ margin: "14px 0 0" }}>One notification a morning with everyone who needs you, never one per client.</p>
        <ul className="au-list">{coachAutomations(autos).map((a) => <Row key={a.id} a={a} patch={patch} />)}</ul>
      </div>
      <aside className="au-side">
        <section className="au-box" aria-label="This morning's list">
          <div className="label">This morning&apos;s list</div>
          {digest ? <Lock title={digest.title} body={digest.body} example={false} /> : <p className="t-s muted">Nobody needs you this morning, so nothing goes.</p>}
          <ul className="au-people">
            {people.map((p) => (
              <li key={p.id}>
                <Link href={p.lines.some((l) => /invite|Start here/.test(l)) ? `/coach/onboarding?client=${p.id}` : "/coach"}><b>{p.name}</b></Link>
                {p.lines.map((l) => <span key={l} className="t-xs muted">{l}</span>)}
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}
