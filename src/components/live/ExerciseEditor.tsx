"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { importExercisesAction, removeClipAction, saveExerciseAction } from "@/server/actions/coach";
import type { LiveExercise } from "@/server/live/coach";
import { blankExercise, MUSCLES, type ExerciseInput } from "@/domain/training/exercise-input";
import { MUSCLE_LABEL, type Muscle } from "@/domain/training/swaps";
import { parseDemoUrl } from "@/domain/content/demo";
import { PageHead, SETUP } from "./PageHead";
import { BACK_TO_SETUP } from "./setup-pages";
import { exerciseCsvTemplate, exercisesToCsv, importable, previewExerciseCsv, type ImportPreview } from "@/domain/training/exercise-csv";

const LOADINGS: [ExerciseInput["loading"], string][] = [
  ["bilateral_total", "Total weight (barbell, machine stack)"], ["per_hand_pair", "Per dumbbell (pair)"], ["unilateral_per_side", "Per side (one arm/leg)"],
  ["bodyweight", "Bodyweight (+ added)"], ["assisted", "Assisted (weight taken off)"], ["plate_loaded_per_side", "Plates per side"],
];
const PATTERNS = ["push", "pull", "legs", "hinge", "delts", "arms", "core"] as const;
const toInput = (e: LiveExercise): ExerciseInput => ({
  id: e.id, name: e.name, equipment: e.equipment, loading: e.loading, movement: e.movement, primary: [...e.primary], secondary: [...(e.secondary ?? [])], kit: e.kit,
  incrementKg: e.incrementKg, cues: [...e.cues], pattern: e.pattern, compound: e.compound, techniques: [...(e.techniques ?? [])] as ExerciseInput["techniques"], demoUrl: e.demo?.url ?? "", archived: e.archived,
});
const muscle = (m: string) => MUSCLE_LABEL[m as Muscle] ?? m;
/** What sort of demo an exercise has, in words Rhys would use. */
const demoWord = (e: LiveExercise) => {
  if (e.clip) return "Your clip";
  if (!e.demo) return null;
  const d = parseDemoUrl(e.demo.url);
  return d?.kind === "youtube" ? "YouTube link" : d?.kind === "vimeo" ? "Vimeo link" : d?.kind === "loom" ? "Loom link" : "Video link";
};

/** Tick the muscles from the list the app knows. A muscle is main or other, not both. */
function MusclePicks({ label, value, other, onChange }: { label: string; value: string[]; other: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="lv-f" style={{ border: 0, padding: 0, margin: "12px 0 0" }}>
      <legend style={{ padding: 0, marginBottom: 6 }}>{label}</legend>
      <div className="lv-picks">
        {MUSCLES.map((m) => (
          <label key={m} className="lv-pick">
            <input type="checkbox" checked={value.includes(m)} onChange={(e) => onChange(e.target.checked ? MUSCLES.filter((x) => x === m || value.includes(x)) : value.filter((x) => x !== m))}
              disabled={other.includes(m) && !value.includes(m)} />
            {muscle(m)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
const MAX_CLIP_MB = 95;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExerciseEditor({ exercises }: { exercises: LiveExercise[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<ExerciseInput | null>(null);
  const [q, setQ] = useState("");
  const [pending, start] = useSafeTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const sheetInput = useRef<HTMLInputElement>(null);
  const shown = exercises.filter((e) => e.name.toLowerCase().includes(q.toLowerCase()));
  const f = open;
  const set = (patch: Partial<ExerciseInput>) => setOpen((x) => (x ? { ...x, ...patch } : x));
  const library = () => exercises.map(toInput);

  async function readSheet(file: File | undefined) {
    if (!file) return;
    setMsg({});
    setOpen(null);
    if (file.size > 2 * 1024 * 1024) { setMsg({ error: "That file's too big for a spreadsheet. Save it as CSV and try again." }); return; }
    setPreview(previewExerciseCsv(await file.text(), library()));
  }

  const add = () => { setOpen(blankExercise()); setPreview(null); setMsg({}); };
  return (
    <>
      <PageHead back={BACK_TO_SETUP} eyebrow={SETUP} title="Exercises" sub={`${exercises.length} exercises. Your own names, cues and demos.`}
        action={<button className="btn btn-accent" onClick={add}>Add exercise</button>} />
      <section className="lv-sec">
      <div className="lv-acts" style={{ marginBottom: 12 }}>
        <input placeholder="Search" aria-label="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 280 }} />
        <button className="btn btn-line" onClick={() => sheetInput.current?.click()}>Import spreadsheet</button>
        <input ref={sheetInput} type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" hidden
          onChange={(e) => { void readSheet(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      <p className="t-xs muted" style={{ margin: "0 0 12px", maxWidth: "65ch" }}>
        Got a lot to add? <button className="lv-link" onClick={() => download("rdh-exercise-template.csv", exerciseCsvTemplate())}>Download the template</button>, fill it in, then import it.
        To change lots at once, <button className="lv-link" onClick={() => download("rdh-exercises.csv", exercisesToCsv(library()))}>download your library</button>, edit it and import it back.
        In Google Sheets, save with File → Download → CSV.
      </p>

      {preview && <ImportPanel preview={preview} pending={pending} onCancel={() => setPreview(null)} onSave={() => start(async () => {
        const r = await importExercisesAction(importable(preview));
        if (r.ok) { setPreview(null); setMsg({ ok: `Done. ${r.added} added, ${r.updated} updated.` }); }
        else setMsg({ error: r.error });
      })} />}

      {f && (
        <div className="lv-card lv-panel" role="group" aria-label={f.id ? `Edit ${f.name}` : "New exercise"}>
          <div className="lv-fields">
            <label>Name<input value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></label>
            <label>Equipment<input value={f.equipment} placeholder="Barbell, cable…" onChange={(e) => set({ equipment: e.target.value })} /></label>
            <label>How weight is counted<select value={f.loading} onChange={(e) => set({ loading: e.target.value as ExerciseInput["loading"] })}>{LOADINGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Pattern<select value={f.pattern} onChange={(e) => set({ pattern: e.target.value as ExerciseInput["pattern"] })}>{PATTERNS.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
            <label>Smallest jump (kg)<input inputMode="decimal" value={f.incrementKg} onChange={(e) => set({ incrementKg: Number(e.target.value) || 0 })} /></label>
            <label>Movement (for swaps)<input value={f.movement} placeholder="horizontal press" onChange={(e) => set({ movement: e.target.value })} /></label>
            <label>Kit (for swaps)<input value={f.kit} placeholder="bench, cable stack" onChange={(e) => set({ kit: e.target.value })} /></label>
            <label>Demo link (https)<input value={f.demoUrl} placeholder="https://youtu.be/…" onChange={(e) => set({ demoUrl: e.target.value })} /></label>
          </div>
          <MusclePicks label="Main muscles" value={f.primary} other={f.secondary} onChange={(v) => set({ primary: v })} />
          <MusclePicks label="Other muscles" value={f.secondary} other={f.primary} onChange={(v) => set({ secondary: v })} />
          <label className="lv-f" style={{ marginTop: 12 }}>Cues, one per line (up to 6)<textarea value={f.cues.join("\n")} onChange={(e) => set({ cues: e.target.value.split("\n").slice(0, 6) })} /></label>
          <div className="lv-acts" style={{ marginTop: 10 }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={f.compound} onChange={(e) => set({ compound: e.target.checked })} />Compound</label>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={f.techniques.includes("rest_pause")} onChange={(e) => set({ techniques: e.target.checked ? [...f.techniques, "rest_pause"] : f.techniques.filter((t) => t !== "rest_pause") })} />Rest-pause OK</label>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={f.techniques.includes("cluster")} onChange={(e) => set({ techniques: e.target.checked ? [...f.techniques, "cluster"] : f.techniques.filter((t) => t !== "cluster") })} />Cluster OK</label>
            {f.id && <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={!!f.archived} onChange={(e) => set({ archived: e.target.checked })} />Archived (hidden from new programmes)</label>}
          </div>
          <ClipSection exerciseId={f.id} clip={exercises.find((e) => e.id === f.id)?.clip} name={f.name} onDone={() => router.refresh()} />
          <div className="lv-acts" style={{ marginTop: 12 }}>
            <button className="btn btn-accent" disabled={pending} onClick={() => start(async () => { const r = await saveExerciseAction({ ...f, cues: f.cues.filter((c) => c.trim()) }); if (r.ok) { setMsg({ ok: `${f.name} saved.` }); setOpen(null); } else setMsg({ error: r.error }); })}>Save</button>
            <button className="btn btn-ghost" onClick={() => setOpen(null)}>Cancel</button>
          </div>
          {msg.error && <p className="lv-msg err">{msg.error}</p>}
        </div>
      )}
      {msg.ok && <p className="lv-msg ok">{msg.ok}</p>}
      {!f && msg.error && <p className="lv-msg err">{msg.error}</p>}
      {shown.length > 0 && (
        <div role="table" aria-label="Your exercises">
          <div className="ex-row th" role="row"><span role="columnheader">Exercise</span><span role="columnheader">Equipment</span><span role="columnheader">Muscles</span><span role="columnheader">Demo</span><span /></div>
          {shown.map((e) => {
            const demo = demoWord(e);
            return (
              <div key={e.id} className="ex-row" role="row">
                <span role="cell" className="nm">{e.name}{e.archived ? <span className="t-xs dim" style={{ fontWeight: 400 }}> · archived</span> : null}</span>
                <span role="cell" className="mu">{e.equipment || <span className="dim">–</span>}</span>
                <span role="cell" className="mu">{e.primary.length ? e.primary.map(muscle).join(", ") : <span className="dim">–</span>}</span>
                <span role="cell" className="mu">{demo ?? <span className="dim">None</span>}</span>
                <span role="cell"><button className="btn btn-line btn-sm" aria-label={`Edit ${e.name}`} onClick={() => { setOpen(toInput(e)); setPreview(null); setMsg({}); window.scrollTo({ top: 0 }); }}>Edit</button></span>
              </div>
            );
          })}
        </div>
      )}
      </section>
    </>
  );
}

function ImportPanel({ preview, pending, onSave, onCancel }: { preview: ImportPreview; pending: boolean; onSave: () => void; onCancel: () => void }) {
  const rows = preview.rows;
  const adds = rows.filter((r) => r.input && r.action === "add").length;
  const updates = rows.filter((r) => r.input && r.action === "update").length;
  const same = rows.filter((r) => r.action === "same").length;
  const bad = rows.filter((r) => r.problems.length);
  const changing = rows.filter((r) => r.input);
  return (
    <div className="lv-card" aria-label="Spreadsheet preview">
      <div className="label">From your spreadsheet</div>
      {preview.problem ? <p className="lv-msg err">{preview.problem}</p> : (
        <>
          <p style={{ margin: "8px 0" }}>
            <b>{adds}</b> to add · <b>{updates}</b> to update{same ? <> · {same} unchanged</> : null}{bad.length ? <> · <b>{bad.length}</b> left out</> : null}
          </p>
          {preview.ignoredColumns.length > 0 && <p className="t-xs muted">Columns I don&apos;t know, so they&apos;re ignored: {preview.ignoredColumns.join(", ")}.</p>}
          {bad.length > 0 && (
            <>
              <div className="label" style={{ marginTop: 10 }}>Left out. Fix these in the sheet and import again</div>
              {bad.map((r) => <div key={r.line} className="lv-row"><div><div className="t">Line {r.line}{r.name ? `: ${r.name}` : ""}</div><div className="s">{r.problems.join(" ")}</div></div></div>)}
            </>
          )}
          {changing.length > 0 && (
            <>
              <div className="label" style={{ marginTop: 10 }}>Will be saved</div>
              {changing.map((r) => <div key={r.line} className="lv-row"><div><div className="t">{r.name}</div><div className="s">{r.action === "add" ? "New" : "Updates your existing one"}</div></div></div>)}
            </>
          )}
        </>
      )}
      <div className="lv-acts" style={{ marginTop: 12 }}>
        {!preview.problem && adds + updates > 0 && <button className="btn btn-accent" disabled={pending} onClick={onSave}>Save {adds + updates} exercise{adds + updates === 1 ? "" : "s"}</button>}
        <button className="btn btn-ghost" onClick={onCancel}>{adds + updates > 0 ? "Cancel" : "Close"}</button>
      </div>
    </div>
  );
}

/** Upload, replace or remove Rhys's own clip for one exercise. */
function ClipSection({ exerciseId, clip, name, onDone }: { exerciseId?: string; clip?: string; name: string; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy?: string; error?: string; ok?: string }>({});
  const [pending, start] = useSafeTransition();
  if (!exerciseId) return <p className="t-xs muted" style={{ marginTop: 12 }}>Save it first, then you can add a clip.</p>;

  function upload(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_CLIP_MB * 1024 * 1024) { setState({ error: `That clip's over ${MAX_CLIP_MB}MB. Trim it to 20 seconds or film at 1080p.` }); return; }
    const x = new XMLHttpRequest();
    x.open("POST", `/api/rhys/clips?exercise=${encodeURIComponent(exerciseId!)}`);
    x.setRequestHeader("content-type", file.type || "application/octet-stream");
    x.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const pct = Math.round((e.loaded / e.total) * 100);
      setState({ busy: pct < 100 ? `Uploading… ${pct}%` : "Making the clip…" });
    };
    x.onload = () => {
      let body: { error?: string } = {};
      try { body = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300) { setState({ ok: "Clip saved. Clients see it on this exercise now." }); onDone(); }
      else setState({ error: body.error ?? (x.status === 401 ? "You've been signed out. Sign in and try again." : "That didn't upload. Try again.") });
    };
    x.onerror = () => setState({ error: "Lost the connection. Try again on Wi-Fi." });
    setState({ busy: "Uploading… 0%" });
    x.send(file);
  }

  return (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line-2)" }}>
      <div className="label">Clip</div>
      <p className="t-xs muted" style={{ margin: "6px 0 10px" }}>Film 5 to 20 seconds on your phone. We keep the first 20 seconds, take the sound off and strip the location. Clients tap it to play on a loop.</p>
      {clip && <video src={clip} controls muted loop playsInline preload="none" aria-label={`${name} clip`} style={{ display: "block", width: "100%", maxWidth: 360, maxHeight: 320, borderRadius: "var(--r-sm)", background: "var(--raise-3)", marginBottom: 10 }} />}
      <div className="lv-acts">
        <button className="btn btn-line" disabled={!!state.busy || pending} onClick={() => input.current?.click()}>{clip ? "Replace clip" : "Upload a clip"}</button>
        {clip && <button className="btn btn-ghost" disabled={!!state.busy || pending} onClick={() => start(async () => {
          const r = await removeClipAction(exerciseId);
          if (r.ok) { setState({ ok: "Clip removed." }); onDone(); } else setState({ error: r.error });
        })}>Remove clip</button>}
        <input ref={input} type="file" accept="video/*" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {state.busy && <p className="t-xs muted" role="status" style={{ marginTop: 8 }}>{state.busy}</p>}
      {state.ok && <p className="lv-msg ok">{state.ok}</p>}
      {state.error && <p className="lv-msg err">{state.error}</p>}
    </div>
  );
}
