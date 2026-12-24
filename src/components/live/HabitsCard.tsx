"use client";

import { useMemo, useRef, useState } from "react";
import { DrawnCheck, Pressable } from "@/components/motion/primitives";
import { DeviceSteps } from "@/components/client/DeviceSteps";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { HabitRing } from "@/components/client/game/Game";
import { POINTS } from "@/domain/engagement/game";
import { habitDoneBy, weekdayOf, type HabitDef } from "@/domain/coaching/plans";
import { nextHabitDay } from "@/domain/coaching/habit-days";
import { HABIT_MAX, habitBoxText, habitStep, parseHabitNumber, stepHabit } from "@/domain/coaching/habit-step";
import type { HabitDayView } from "@/server/live/client";

const fmtNum = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayName = (iso: string) => WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]!;

type Draft = Record<string, { done: boolean; value: number | null }>;
type Save = (day: string, entries: { habitKey: string; done: boolean; value: number | null }[], complete: boolean) => Promise<{ ok: true; day: HabitDayView } | { ok: false; error: string }>;

const draftOf = (d: HabitDayView): Draft => Object.fromEntries(d.habits.map((h) => [h.def.id, { done: h.done, value: h.value }]));
/** whether a habit counts, worked out the way the server does it */
const countsFor = (def: HabitDef, x: { done: boolean; value: number | null }) => (def.kind === "tick" ? x.done : habitDoneBy(def, x.value));

/**
 * A habit with a number: steps against a target, or a weigh-in written down. − and + nudge it by a
 * sensible step from the last number they wrote; nothing is saved until they tap Save. The box ticks
 * itself once the number counts. A weigh-in is only a number: no praise, nothing compared.
 */
function HabitNumber({ day, busy, def, on, value, last, locked, onChange }: { day: string; busy: boolean; def: HabitDef; on: boolean; value: number | null; last: number | null; locked: boolean; onChange: (v: number | null, ok: boolean) => void }) {
  const { emit } = useFeedback();
  const [buf, setBuf] = useState(habitBoxText(value));
  const [err, setErr] = useState<string | null>(null);
  const step = habitStep(def);
  const set = (text: string) => {
    setBuf(text);
    const v = parseHabitNumber(text);
    if (v != null && !(Number.isFinite(v) && v >= 0 && v <= HABIT_MAX)) { setErr("That number doesn't look right."); onChange(null, false); return; }
    setErr(null);
    onChange(v, true);
  };
  const nudge = (dir: 1 | -1) => {
    emit("selection"); // in the tap
    const cur = parseHabitNumber(buf);
    set(habitBoxText(stepHabit(cur != null && Number.isFinite(cur) ? cur : null, dir, step, last ?? (def.kind === "target" ? def.target ?? null : null))));
  };
  const hint = def.detail ?? (def.kind === "target" ? `Target ${fmtNum(def.target ?? 0)} ${def.unit ?? ""}`.trim() : null);
  const unitWord = def.unit ? ` ${def.unit}` : "";
  return (
    <>
    <div className={`habit habit-n ${on ? "on" : ""}`}>
      <span className="box" aria-hidden><DrawnCheck done={on} size={18} stroke={3} /></span>
      <label htmlFor={`hn-${def.id}`}>
        <span className="ht" style={{ display: "block" }}>{def.label}</span>
        {hint && <span className="hd" style={{ display: "block" }}>{hint}</span>}
        {err && <span className="hd hn-err" role="alert" style={{ display: "block" }}>{err}</span>}
      </label>
      <span className="hn-box">
        {!locked && <button type="button" className="hn-step" aria-label={`${fmtNum(step)}${unitWord} less`} onClick={() => nudge(-1)}>−</button>}
        <input id={`hn-${def.id}`} className="num" inputMode="decimal" enterKeyHint="done" autoComplete="off" value={buf} readOnly={locked}
          placeholder={last != null ? habitBoxText(last) : "–"} aria-label={`${def.label}${def.unit ? ` in ${def.unit}` : ""}`} onChange={(e) => set(e.target.value)} />
        {!locked && <button type="button" className="hn-step" aria-label={`${fmtNum(step)}${unitWord} more`} onClick={() => nudge(1)}>+</button>}
        {def.unit && <span className="hn-unit">{def.unit}</span>}
      </span>
    </div>
    {!locked && /^steps?$/i.test(def.unit?.trim() ?? "") && <details className="device-habit">
      <summary>Import steps</summary>
      <DeviceSteps day={day} disabled={busy} apply={steps => set(String(steps))} />
    </details>}
    </>
  );
}

/**
 * Daily habits on Today: today and the two days before it. Ticks and numbers are kept on the screen
 * until Save, or "Complete for the day", which saves and moves on to the next day. Older days aren't
 * shown at all; the server and Postgres refuse them too. Completing a day is only a note that they're
 * finished: what counts is still worked out from the ticks. Points only fly for today's ticks.
 */
export function HabitsCard({ days: initial, today, save, closedKey, onTodayTicks, onClosed }: {
  days: HabitDayView[];
  today: string;
  save: Save;
  closedKey: number;
  /** today's saved ticks went up or down by `delta`: moves the points bar. Returns whether the level went up. */
  onTodayTicks: (delta: number, from: HTMLElement | null) => boolean;
  onClosed: () => void;
}) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [days, setDays] = useState(initial);
  const [day, setDay] = useState(today);
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(initial.map((d) => [d.day, draftOf(d)])));
  const [bad, setBad] = useState<Record<string, Set<string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const foot = useRef<HTMLDivElement>(null);

  const cur = days.find((d) => d.day === day)!;
  const draft = drafts[day] ?? {};
  const isToday = day === today;
  const label = (iso: string) => (iso === today ? "Today" : iso === days[1]?.day ? "Yesterday" : dayName(iso));
  const dirty = useMemo(() => cur.habits.some((h) => {
    const x = draft[h.def.id] ?? { done: false, value: null };
    return countsFor(h.def, x) !== h.done || (h.def.kind !== "tick" && x.value !== h.value);
  }), [cur, draft]);
  const invalid = (bad[day]?.size ?? 0) > 0;
  const doneNow = cur.habits.filter((h) => countsFor(h.def, draft[h.def.id] ?? { done: false, value: null })).length;
  const todayView = days.find((d) => d.day === today)!;
  const ringDone = todayView.habits.filter((h) => h.done).length;

  const edit = (id: string, next: { done: boolean; value: number | null }) => setDrafts((d) => ({ ...d, [day]: { ...d[day], [id]: next } }));
  const switchDay = (d: string) => { if (d === day) return; emit("selection"); setError(null); setDay(d); };

  const send = async (complete: boolean) => {
    if (busy || invalid) return;
    setBusy(true); setError(null);
    const entries = cur.habits.map((h) => ({ habitKey: h.def.id, done: draft[h.def.id]?.done ?? false, value: draft[h.def.id]?.value ?? null }));
    const before = cur.habits.filter((h) => h.done).length;
    const r = await save(day, entries, complete).catch(() => ({ ok: false as const, error: "Couldn't save. Check your signal and try again." }));
    setBusy(false);
    if (!r.ok) { emit("warning"); setError(r.error); return; }
    const after = r.day.habits.filter((h) => h.done).length;
    setDays((all) => all.map((d) => (d.day === day ? r.day : d)));
    setDrafts((all) => ({ ...all, [day]: draftOf(r.day) }));
    if (isToday && after !== before) {
      // today's ticks move the points bar; one sound for the biggest thing this did
      const up = onTodayTicks(after - before, foot.current);
      const closes = complete && after === r.day.habits.length;
      emit(after < before ? "confirm" : up ? "levelUp" : closes ? "ringClosed" : "habitComplete");
      if (closes) onClosed();
    } else {
      emit("confirm");
    }
    if (complete) {
      const nxt = nextHabitDay(today, day);
      toast({ title: `${label(day)}'s habits done`, body: nxt !== day ? `On to ${label(nxt).toLowerCase()}.` : "You can still change them today." });
      setDay(nxt);
    } else {
      toast({ title: `${label(day)}'s habits saved`, body: cur.completed ? "Still marked done." : "The day stays open until you tap Complete for the day." });
    }
  };

  const say = !cur.habits.length ? "Nothing due this day."
    : cur.completed ? (isToday ? "Done for today." : `Done for ${label(day).toLowerCase()}.`)
    : dirty ? "Not saved yet."
    : doneNow === cur.habits.length ? "All ticked. Complete the day when you're ready."
    : `${cur.habits.length - doneNow} to tick${isToday ? `, ${POINTS.habit} points each` : ""}`;

  return (
    <section className="section hc" id="habits" aria-label="Daily habits" data-tour="habits">
      <div className="gm-ring-head">
        <HabitRing done={ringDone} total={todayView.habits.length} closedKey={closedKey} />
        <div>
          <span className="label">Daily habits</span>
          <span className={`gm-ring-say${cur.completed ? " done" : ""}`} style={{ display: "block" }} aria-live="polite">{say}</span>
        </div>
      </div>
      <div className="seg hc-days" role="radiogroup" aria-label="Which day">
        {days.map((d) => (
          <button key={d.day} type="button" role="radio" aria-checked={day === d.day} onClick={() => switchDay(d.day)}>
            {label(d.day)}{d.completed ? <span className="hc-done">, done</span> : null}
          </button>
        ))}
      </div>
      <div className="habits">
        {cur.habits.map(({ def, last }) => {
          const x = draft[def.id] ?? { done: false, value: null };
          const on = countsFor(def, x);
          return def.kind !== "tick" ? (
            <HabitNumber day={day} busy={busy} key={`${day}-${def.id}`} def={def} on={on} value={x.value} last={last} locked={false}
              onChange={(v, ok) => {
                setBad((b) => { const s = new Set(b[day] ?? []); if (ok) s.delete(def.id); else s.add(def.id); return { ...b, [day]: s }; });
                if (ok) edit(def.id, { done: false, value: v });
              }} />
          ) : (
            <Pressable key={`${day}-${def.id}`} className={`habit ${on ? "on" : ""}`} onClick={() => { emit(on ? "confirm" : "selection"); edit(def.id, { done: !on, value: null }); }} aria-pressed={on} feedback={null} size="large">
              <span className="box"><DrawnCheck done={on} size={18} stroke={3} /></span>
              <span>
                <span className="ht" style={{ display: "block" }}>{def.label}</span>
                {def.detail && <span className="hd" style={{ display: "block" }}>{def.detail}</span>}
              </span>
              <span className="t-xs dim">{on ? "Tap to undo" : ""}</span>
            </Pressable>
          );
        })}
      </div>
      {cur.habits.length > 0 && (
        <div className="hc-foot" ref={foot}>
          {error && <p className="t-xs hc-err" role="alert">{error}</p>}
          <div className="hc-btns" data-tour="save-habits">
            <button type="button" className={`btn${cur.completed ? " btn-accent" : ""}`} disabled={busy || !dirty || invalid} onClick={() => void send(false)}>Save</button>
            {!cur.completed && <button type="button" className="btn btn-accent" disabled={busy || invalid} onClick={() => void send(true)}>Complete for the day</button>}
          </div>
          {!isToday && <p className="t-xs dim hc-note">You can fill in the last two days. Older ones are closed.</p>}
        </div>
      )}
    </section>
  );
}
