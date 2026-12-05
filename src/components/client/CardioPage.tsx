"use client";

import { useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import "./extras.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Pressable, ProgressBar } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { addDays, cardioProblems, cardioWeek, EFFORT_LABEL, KIND_LABEL, loggedText, weekOf, type CardioKind, type Effort } from "@/domain/engagement/cardio";
import { TODAY } from "@/prototype/fixtures";
import { useExtras } from "@/prototype/extras-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";
import { logActivity } from "@/prototype/activity-store";

const ME = DEMO_CLIENT_ID;
const fmtDay = (iso: string) => (iso === TODAY ? "Today" : iso === addDays(TODAY, -1) ? "Yesterday" : new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }));

/**
 * Cardio outside the plan. Quick to log, Rhys sees it, and it counts toward Rhys's weekly cardio
 * only up to what's planned. No praise for doing more: the words stay plain whatever the number.
 */
export function CardioPage() {
  const [x, setX, hydrated] = useExtras();
  const { emit } = useFeedback();
  const toast = useToast();
  const [kind, setKind] = useState<CardioKind>("walk");
  const [minutes, setMinutes] = useState(30);
  const [km, setKm] = useState("");
  const [effort, setEffort] = useState<Effort>("easy");
  const [date, setDate] = useState(TODAY);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  if (!hydrated) return <ClientShell active="train"><div style={{ minHeight: 600 }} /></ClientShell>;

  const target = x.cardioTarget[ME] ?? 0;
  const week = cardioWeek(x.cardio, ME, TODAY, target);
  const mine = x.cardio.filter((e) => e.clientId === ME && e.date >= weekOf(TODAY)).sort((a, b) => b.date.localeCompare(a.date));
  const days = Array.from({ length: 8 }, (_, i) => addDays(TODAY, -i));

  const save = () => {
    const distanceKm = km.trim() ? Number(km) : undefined;
    const probs = cardioProblems({ minutes, distanceKm, date }, TODAY);
    if (probs.length) { setErrors(probs); return; }
    const entry = { id: `cd_${Date.now().toString(36)}`, clientId: ME, date, kind, minutes, distanceKm, effort, note: note.trim() || undefined };
    const after = cardioWeek([...x.cardio, entry], ME, TODAY, target);
    emit("confirm");
    setX((s) => ({ ...s, cardio: [...s.cardio, entry] }));
    const title = loggedText(week, after);
    toast({ title, body: `${KIND_LABEL[kind]}, ${minutes} min${distanceKm ? `, ${distanceKm} km` : ""}` });
    logActivity(`You logged a ${KIND_LABEL[kind].toLowerCase()}`, `${minutes} min · ${fmtDay(date)}`);
    setErrors([]); setNote(""); setKm("");
  };

  return (
    <ClientShell active="train">
      <ProtoBar items={[{ href: "/client/more", label: "← More" }, { href: "/coach/goals", label: "What Rhys sees →" }]} />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">Cardio</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Log cardio</h1>
        <p className="t-s muted" style={{ margin: "6px 0 0" }}>A walk, a run, a class. Anything outside your plan. Rhys sees it with your check-in.</p>
      </section>

      <section className="section" aria-label="This week">
        <div className="xx-week">
          <div className="top">
            <span className="label">This week</span>
            {target > 0 && <span className="t-xs muted">Rhys planned {target} min</span>}
          </div>
          <div className="xx-big num">{week.minutes}<small>min</small></div>
          {target > 0 && <ProgressBar value={week.counted} max={target} label={`Cardio toward ${target} minutes`} />}
          <div className="t-s muted">{week.text}</div>
        </div>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Log it">
        <div className="xx-form">
          <div className="xx-f">
            <span id="cd-kind">What</span>
            <div className="xx-chips" role="radiogroup" aria-labelledby="cd-kind">
              {(Object.keys(KIND_LABEL) as CardioKind[]).map((k) => (
                <button key={k} className="xx-chip" role="radio" aria-checked={k === kind} onClick={() => { emit("selection"); setKind(k); }}>{KIND_LABEL[k]}</button>
              ))}
            </div>
          </div>
          <div className="xx-f">
            <span id="cd-min">Minutes</span>
            <div className="xx-step">
              <button aria-label="5 minutes less" onClick={() => { emit("selection"); setMinutes((m) => Math.max(5, m - 5)); }}>−</button>
              <input aria-labelledby="cd-min" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(Number(e.target.value.replace(/\D/g, "")) || 0)} />
              <button aria-label="5 minutes more" onClick={() => { emit("selection"); setMinutes((m) => Math.min(300, m + 5)); }}>+</button>
            </div>
          </div>
          <div className="xx-row">
            <label className="xx-f"><span>Distance (km)</span><input inputMode="decimal" placeholder="Optional" value={km} onChange={(e) => setKm(e.target.value.replace(/[^\d.]/g, ""))} /></label>
            <label className="xx-f"><span>When</span>
              <select value={date} onChange={(e) => setDate(e.target.value)}>
                {days.map((d) => <option key={d} value={d}>{fmtDay(d)}</option>)}
              </select>
            </label>
          </div>
          <div className="xx-f">
            <span id="cd-eff">How hard</span>
            <div className="xx-chips" role="radiogroup" aria-labelledby="cd-eff">
              {(Object.keys(EFFORT_LABEL) as Effort[]).map((k) => (
                <button key={k} className="xx-chip" role="radio" aria-checked={k === effort} onClick={() => { emit("selection"); setEffort(k); }}>{EFFORT_LABEL[k]}</button>
              ))}
            </div>
          </div>
          <label className="xx-f"><span>Note for Rhys</span><input placeholder="Optional, like 'spin class'" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} /></label>
          {errors.length > 0 && <div role="alert">{errors.map((e) => <p key={e} className="xx-err">{e}</p>)}</div>}
          <Pressable className="btn btn-accent btn-lg" feedback={null} onClick={save}>Log it</Pressable>
        </div>
      </section>

      <div className="sec-gap" />
      <section className="section" aria-label="Logged this week">
        <div className="sec-head"><span className="label">Logged this week</span></div>
        {mine.length === 0 ? <p className="fr-empty">Nothing yet this week.</p> : (
          <ul className="xx-list">
            {mine.map((e) => (
              <li key={e.id}>
                <div>
                  <div className="t">{KIND_LABEL[e.kind]} · <span className="num">{e.minutes} min</span>{e.distanceKm ? <span className="num"> · {e.distanceKm} km</span> : null}</div>
                  <div className="s">{fmtDay(e.date)} · {EFFORT_LABEL[e.effort].split(",")[0]}{e.note ? ` · ${e.note}` : ""}</div>
                </div>
                <button className="xx-link" onClick={() => { setX((s) => ({ ...s, cardio: s.cardio.filter((y) => y.id !== e.id) })); toast({ title: "Removed" }); }} aria-label={`Remove ${KIND_LABEL[e.kind]} on ${fmtDay(e.date)}`}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        <p className="t-xs dim" style={{ marginTop: 10 }}>Your sessions and steps come from your plan. This is just for the extras.</p>
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
