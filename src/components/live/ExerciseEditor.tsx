"use client";

import { useState, useTransition } from "react";
import { saveExerciseAction } from "@/server/actions/coach";
import type { ExerciseInput, LiveExercise } from "@/server/live/coach";

const LOADINGS: [ExerciseInput["loading"], string][] = [
  ["bilateral_total", "Total weight (barbell, machine stack)"], ["per_hand_pair", "Per dumbbell (pair)"], ["unilateral_per_side", "Per side (one arm/leg)"],
  ["bodyweight", "Bodyweight (+ added)"], ["assisted", "Assisted (weight taken off)"], ["plate_loaded_per_side", "Plates per side"],
];
const PATTERNS = ["push", "pull", "legs", "hinge", "delts", "arms", "core"] as const;
const blank: ExerciseInput = { name: "", equipment: "", loading: "bilateral_total", movement: "", primary: [], secondary: [], kit: "", incrementKg: 2.5, cues: [], pattern: "push", compound: false, techniques: [], demoUrl: "" };
const toInput = (e: LiveExercise): ExerciseInput => ({
  id: e.id, name: e.name, equipment: e.equipment, loading: e.loading, movement: e.movement, primary: [...e.primary], secondary: [...(e.secondary ?? [])], kit: e.kit,
  incrementKg: e.incrementKg, cues: [...e.cues], pattern: e.pattern, compound: e.compound, techniques: [...(e.techniques ?? [])] as ExerciseInput["techniques"], demoUrl: e.demo?.url ?? "", archived: e.archived,
});
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function ExerciseEditor({ exercises }: { exercises: LiveExercise[] }) {
  const [open, setOpen] = useState<ExerciseInput | null>(null);
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const shown = exercises.filter((e) => e.name.toLowerCase().includes(q.toLowerCase()));
  const f = open;
  const set = (patch: Partial<ExerciseInput>) => setOpen((x) => (x ? { ...x, ...patch } : x));
  return (
    <div>
      <div className="lv-acts" style={{ marginBottom: 12 }}>
        <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 280 }} />
        <button className="btn btn-accent" onClick={() => { setOpen({ ...blank }); setMsg({}); }}>Add exercise</button>
      </div>
      {f && (
        <div className="lv-card">
          <div className="lv-fields">
            <label>Name<input value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></label>
            <label>Equipment<input value={f.equipment} placeholder="Barbell, cable…" onChange={(e) => set({ equipment: e.target.value })} /></label>
            <label>How weight is counted<select value={f.loading} onChange={(e) => set({ loading: e.target.value as ExerciseInput["loading"] })}>{LOADINGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Pattern<select value={f.pattern} onChange={(e) => set({ pattern: e.target.value as ExerciseInput["pattern"] })}>{PATTERNS.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
            <label>Smallest jump (kg)<input inputMode="decimal" value={f.incrementKg} onChange={(e) => set({ incrementKg: Number(e.target.value) || 0 })} /></label>
            <label>Movement (for swaps)<input value={f.movement} placeholder="horizontal press" onChange={(e) => set({ movement: e.target.value })} /></label>
            <label>Kit (for swaps)<input value={f.kit} placeholder="bench, cable stack" onChange={(e) => set({ kit: e.target.value })} /></label>
            <label>Main muscles (commas)<input value={f.primary.join(", ")} onChange={(e) => set({ primary: list(e.target.value) })} /></label>
            <label>Other muscles (commas)<input value={f.secondary.join(", ")} onChange={(e) => set({ secondary: list(e.target.value) })} /></label>
            <label>Demo link (https)<input value={f.demoUrl} placeholder="https://youtu.be/…" onChange={(e) => set({ demoUrl: e.target.value })} /></label>
          </div>
          <label className="lv-f" style={{ marginTop: 12 }}>Cues, one per line (up to 6)<textarea value={f.cues.join("\n")} onChange={(e) => set({ cues: e.target.value.split("\n").slice(0, 6) })} /></label>
          <div className="lv-acts" style={{ marginTop: 10 }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={f.compound} onChange={(e) => set({ compound: e.target.checked })} />Compound</label>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={f.techniques.includes("rest_pause")} onChange={(e) => set({ techniques: e.target.checked ? [...f.techniques, "rest_pause"] : f.techniques.filter((t) => t !== "rest_pause") })} />Rest-pause OK</label>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={f.techniques.includes("cluster")} onChange={(e) => set({ techniques: e.target.checked ? [...f.techniques, "cluster"] : f.techniques.filter((t) => t !== "cluster") })} />Cluster OK</label>
            {f.id && <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={!!f.archived} onChange={(e) => set({ archived: e.target.checked })} />Archived (hidden from new programmes)</label>}
          </div>
          <div className="lv-acts" style={{ marginTop: 12 }}>
            <button className="btn btn-accent" disabled={pending} onClick={() => start(async () => { const r = await saveExerciseAction({ ...f, cues: f.cues.filter((c) => c.trim()) }); if (r.ok) { setMsg({ ok: `${f.name} saved.` }); setOpen(null); } else setMsg({ error: r.error }); })}>Save</button>
            <button className="btn btn-ghost" onClick={() => setOpen(null)}>Cancel</button>
          </div>
          {msg.error && <p className="lv-msg err">{msg.error}</p>}
        </div>
      )}
      {msg.ok && <p className="lv-msg ok">{msg.ok}</p>}
      {shown.map((e) => (
        <button key={e.id} className="lv-row" style={{ width: "100%", textAlign: "left" }} onClick={() => { setOpen(toInput(e)); setMsg({}); window.scrollTo({ top: 0 }); }}>
          <div><div className="t">{e.name}{e.archived ? <span className="t-xs dim"> · archived</span> : null}</div><div className="s">{e.equipment} · {e.primary.join(", ")}</div></div>
          <span className="t-xs muted">Edit</span>
        </button>
      ))}
    </div>
  );
}
