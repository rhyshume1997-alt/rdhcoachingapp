"use client";

import type { ReactNode } from "react";
import "./reminders.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { addDays, clientAutomations, META, type Automation, type ClientAutomationId } from "@/domain/coaching/automations";

export const REMINDER_LABEL: Record<ClientAutomationId, string> = {
  checkin_eve: "The night before check-in",
  checkin_day: "Check-in day",
  checkin_late: "If your check-in's late",
  session_morning: "Training days",
  habits_evening: "Habits not ticked",
  onboarding_nudge: "Finishing setting up",
  rhys_replied: "Rhys replies to your check-in",
  from_rhys: "Rhys sends you something",
  plan_changed: "Your plan changes",
  booking_cancelled: "Rhys cancels a session",
  goal_agreed: "Rhys agrees a goal",
  rhys_asks: "Rhys asks you something",
};
const WHEN: Partial<Record<ClientAutomationId, (a: Automation) => string>> = {
  checkin_eve: (a) => `${a.time}, the evening before`,
  checkin_day: (a) => `${a.time}, if it's not in yet`,
  checkin_late: (a) => `${a.time} the day after. Once`,
  session_morning: (a) => `${a.time}, never on rest days`,
  habits_evening: (a) => `${a.time}, only if some are left`,
  onboarding_nudge: (a) => `${a.time}, twice at most`,
};
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export interface SentItem { key: string; title: string; body: string; sentAt: string; via: string }

export interface RemindersViewProps {
  today: string;
  items: SentItem[];
  ready: boolean;
  autos: Automation[];
  off: ClientAutomationId[];
  quiet: { from: string; to: string };
  onToggle: (id: ClientAutomationId, on: boolean) => void;
  onQuiet: (q: { from: string; to: string }) => void;
  /** the "on this phone" box */
  phone: ReactNode;
  /** live only: the days they train, so training reminders never land on a rest day */
  trainingDays?: number[];
  onTrainingDays?: (days: number[]) => void;
  /** dates are London dates; times shown are London too */
  listNote?: string;
  status?: ReactNode;
  top?: ReactNode;
}

export function RemindersView(p: RemindersViewProps) {
  const when = (iso: string) => {
    const local = new Date(iso);
    const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(local);
    const t = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }).format(local);
    const day = d === p.today ? "Today" : d === addDays(p.today, -1) ? "Yesterday" : local.toLocaleDateString("en-GB", { weekday: "long", timeZone: "Europe/London" });
    return `${day}, ${t}`;
  };
  const mine = clientAutomations(p.autos).filter((a) => a.on && a.id !== "onboarding_nudge");
  return (
    <>
      {p.top}
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 18 }}>
        <div className="label accent">Reminders</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Nudges from Rhys</h1>
        <p className="t-s muted" style={{ margin: "6px 0 0" }}>Only when something&apos;s due. Never more than two a day, never at night.</p>
      </section>

      <section className="section" aria-label="On this phone">{p.phone}</section>

      <div className="sec-gap" />
      <section className="section" aria-label="Sent to you">
        <div className="sec-head"><span className="label">Sent to you</span><span className="t-xs dim">{p.listNote ?? "Last 3 days"}</span></div>
        {!p.ready ? <div style={{ minHeight: 120 }} /> : p.items.length === 0 ? (
          <p className="fr-empty">Nothing yet. They&apos;ll show here when something&apos;s due.</p>
        ) : (
          <ul className="rm-list">
            {p.items.map((r) => (
              <li key={r.key}>
                <div className="rm-t">{r.title}</div>
                <div className="rm-b">{r.body}</div>
                <div className="t-xs dim">{when(r.sentAt)} · {r.via}</div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="What you get">
        <div className="sec-head"><span className="label">What you get</span>{p.status}</div>
        <div className="rm-opts">
          {mine.map((a) => {
            const id = a.id as ClientAutomationId;
            const required = META[id].required;
            const on = required || !p.off.includes(id);
            return (
              <label key={id} className="rm-opt">
                <span>
                  <span className="rm-ol">{REMINDER_LABEL[id]}</span>
                  <span className="t-xs dim">{required ? "Rhys needs this one, so it stays on" : WHEN[id]?.(a) ?? "As soon as it happens"}</span>
                </span>
                <input type="checkbox" role="switch" checked={on} disabled={required} onChange={(e) => p.onToggle(id, e.target.checked)} aria-label={REMINDER_LABEL[id]} />
              </label>
            );
          })}
        </div>
        {p.trainingDays && p.onTrainingDays && mine.some((a) => a.id === "session_morning") && !p.off.includes("session_morning") && (
          <div className="rm-quiet">
            <span className="rm-ol">Which days do you train?</span>
            <span className="t-xs dim">Training reminders only come on these days, and never more than Rhys has planned for the week.</span>
            <div className="rm-days" role="group" aria-label="Training days">
              {DAYS.map((d, i) => {
                const n = i + 1;
                const on = p.trainingDays!.includes(n);
                return (
                  <button key={d} type="button" className={`rm-day${on ? " on" : ""}`} aria-pressed={on}
                    onClick={() => p.onTrainingDays!(on ? p.trainingDays!.filter((x) => x !== n) : [...p.trainingDays!, n].sort())}>{d}</button>
                );
              })}
            </div>
          </div>
        )}
        <div className="rm-quiet">
          <span className="rm-ol">Quiet hours</span>
          <span className="t-xs dim">Nothing comes between these times. Anything due then is skipped.</span>
          <div className="rm-qt">
            <label>From <input type="time" value={p.quiet.from} onChange={(e) => p.onQuiet({ ...p.quiet, from: e.target.value })} /></label>
            <label>To <input type="time" value={p.quiet.to} onChange={(e) => p.onQuiet({ ...p.quiet, to: e.target.value })} /></label>
          </div>
        </div>
      </section>
      <div className="sec-gap" />
    </>
  );
}
