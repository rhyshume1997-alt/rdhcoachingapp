"use client";

import { checkFocus, focusEnd, FOCUS_DAYS, FOCUS_KINDS, FOCUS_MAX, parseAt, showAt, type FocusInput, type FocusKind, type FocusOptions, type FocusView } from "@/domain/coaching/published-focus";
import { FocusCard } from "./FocusCard";

export interface FocusDraft { body: string; kind: FocusKind; ref: string; target: string; at: string }
export interface ReplyFocusProps { options: FocusOptions; /** Rhys's private note for this check-in. Only copied when Rhys taps */ note: string | null; now: FocusView | null; today: string }
export const EMPTY_FOCUS: FocusDraft = { body: "", kind: "other", ref: "", target: "5", at: "" };
export const draftOf = (f: FocusInput | null): FocusDraft | null => (f ? { body: f.body, kind: f.kind, ref: f.ref ?? "", target: String(f.target ?? 5), at: f.loomAt == null ? "" : showAt(f.loomAt) } : null);
/** What would be sent, or why it can't be yet. */
export function readFocus(d: FocusDraft, video: boolean) {
  return checkFocus({ body: d.body, kind: d.kind, ref: d.ref, target: Number(d.target), loomAt: video ? parseAt(d.at) : null });
}

const ACTION: Partial<Record<FocusKind, string>> = { sessions: "Open your training", habit: "Open your habits", food: "Open your food", protein: "Open your food" };

/** A focus the client will see beside the reply. Starts empty every time: private notes are never put in it for him. */
export function FocusComposer({ id, d, onChange, video, name, p }: { id: string; d: FocusDraft; onChange: (d: FocusDraft | null) => void; video: boolean; name?: string; p: ReplyFocusProps }) {
  const set = (x: Partial<FocusDraft>) => onChange({ ...d, ...x });
  const r = readFocus(d, video);
  const who = name ?? "The client";
  const kinds = (Object.keys(FOCUS_KINDS) as FocusKind[]).filter((k) => (k !== "habit" || p.options.habits.length) && (k !== "workout" || p.options.workouts.length) && (k !== "protein" || p.options.protein));
  const from = p.now?.from ?? p.today;
  return (
    <section className="focus-out" aria-label="Focus they'll see">
      <label htmlFor={`fo-${id}`}>What should {name ?? "they"} work on?</label>
      <textarea id={`fo-${id}`} rows={2} maxLength={FOCUS_MAX} value={d.body} onChange={(e) => set({ body: e.target.value })} placeholder="One thing, in plain words" />
      {p.note && !d.body.trim() && <button type="button" className="btn btn-line btn-sm" onClick={() => set({ body: p.note!.slice(0, FOCUS_MAX) })}>Copy in your private note</button>}
      <div className="focus-row">
        <label>Check against
          <select value={d.kind} onChange={(e) => { const kind = e.target.value as FocusKind; set({ kind, ref: kind === "habit" ? p.options.habits[0]?.id ?? "" : kind === "workout" ? p.options.workouts[0] ?? "" : "", target: kind === "workout" ? "1" : d.target }); }}>
            {kinds.map((k) => <option key={k} value={k}>{FOCUS_KINDS[k]}</option>)}
          </select>
        </label>
        {d.kind === "habit" && <label>Which habit<select value={d.ref} onChange={(e) => set({ ref: e.target.value })}>{p.options.habits.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}</select></label>}
        {d.kind === "workout" && <label>Which workout<select value={d.ref} onChange={(e) => set({ ref: e.target.value })}>{p.options.workouts.map((w) => <option key={w}>{w}</option>)}</select></label>}
        {d.kind !== "other" && <label>{d.kind === "sessions" || d.kind === "workout" ? "Times this week" : "Days this week"}
          <select value={d.target} onChange={(e) => set({ target: e.target.value })}>{Array.from({ length: FOCUS_DAYS }, (_, i) => <option key={i}>{i + 1}</option>)}</select></label>}
        {video && <label>Video time, if there is one<input inputMode="text" value={d.at} placeholder="1:20" onChange={(e) => set({ at: e.target.value })} /></label>}
      </div>
      {r.ok ? (
        <figure className="focus-prev">
          <figcaption>What {who} will see</figcaption>
          <FocusCard preview today={p.today} f={{ ...r.focus, from, to: focusEnd(from), days: p.now?.days ?? [], href: r.focus.kind === "other" ? null : "#", action: r.focus.kind === "workout" ? `Open ${r.focus.ref}` : ACTION[r.focus.kind] ?? null }} />
        </figure>
      ) : d.body.trim() ? <p className="lv-msg err" role="alert">{r.error}</p> : <p className="t-xs dim">Write it and you&apos;ll see how it looks to {name ?? "them"} before it goes.</p>}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>{p.now ? "Take the focus down" : "Leave the focus out"}</button>
    </section>
  );
}
