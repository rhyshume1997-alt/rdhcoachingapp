"use client";

import { GrowText } from "@/components/ui/FoldText";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { SubmitButton, useActionPhase } from "@/components/feedback/Submit";
import { useConfirm } from "@/components/ui/Confirm";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { METHOD_COPY } from "@/components/client/TimeFit";
import { blankProgramme, programmeProblems, SET_TYPES, workingSet, type ProgrammeBody, type ProgrammeExercise, type ProgrammeSet } from "@/domain/coaching/programme";
import { FIT_ORDER } from "@/domain/training/time-fit";
import { summariseSets } from "@/domain/training/set-summary";
import { discardDraftAction, saveProgrammeAction } from "@/server/actions/coach";
import { discardTemplateDraftAction, saveProgrammeTemplateAction } from "@/server/actions/templates";

type Ex = { id: string; name: string; pattern: string };
const PATTERN_LABEL: Record<string, string> = { push: "Push", pull: "Pull", legs: "Legs", hinge: "Hinge", delts: "Delts", arms: "Arms", core: "Core" };

const Up = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M3.5 10 8 5.5l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Down = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M3.5 6 8 10.5 12.5 6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Cross = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="m4.5 4.5 7 7m0-7-7 7" strokeLinecap="round" /></svg>;

/** Rest picks, in seconds. A value typed before (or from a template) that isn't here is added to the list. */
const RESTS = [30, 45, 60, 90, 120, 150, 180, 240];
const restWord = (sec: number) => {
  if (sec < 60) return `${sec} sec`;
  const m = Math.floor(sec / 60), r = sec % 60;
  return r ? `${m} min ${r}` : `${m} min`;
};

/** − and + either side of a number box: one tap each way, kept inside min and max. */
function Step({ label, value, min, max, onSet, children }: { label: string; value: number | undefined; min: number; max: number; onSet: (v: number) => void; children: ReactNode }) {
  const { emit } = useFeedback();
  const tap = (v: number) => { emit("selection"); onSet(Math.min(max, Math.max(min, v))); };
  return (
    <span className="pg-step">
      <button type="button" className="pg-stb" aria-label={`${label}, one less`} disabled={value == null || value <= min} onClick={() => tap((value ?? min) - 1)}>−</button>
      {children}
      <button type="button" className="pg-stb" aria-label={`${label}, one more`} disabled={value != null && value >= max} onClick={() => tap(value == null ? 1 : value + 1)}>+</button>
    </span>
  );
}

const move = <T,>(xs: T[], i: number, d: -1 | 1): T[] => {
  const j = i + d;
  if (j < 0 || j >= xs.length) return xs;
  const out = [...xs];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
};

/**
 * Rhys writes a client's programme here. Saving keeps a draft only Rhys sees; publishing makes it
 * a new version the client gets next time they open a workout. Sessions already logged keep
 * pointing at the version they answered.
 *
 * With `template`, the same editor writes one of Rhys's templates: the draft is the template's,
 * and "publishing" saves it as the template's next version. No client sees it until Rhys applies it.
 * `onChange` hands every edit to the page (the weekly sets panel beside it).
 */
export function ProgrammeEditor({ clientId, clientName, library, initial, publishedVersion, hasDraft, template, onChange }: {
  clientId: string; clientName: string; library: Ex[]; initial: ProgrammeBody | null; publishedVersion: number | null; hasDraft: boolean;
  template?: { id: string }; onChange?: (p: ProgrammeBody) => void;
}) {
  const router = useRouter();
  const { emit } = useFeedback();
  const toast = useToast();
  const [p, setP] = useState<ProgrammeBody>(() => initial ?? blankProgramme());
  const [ask, confirmNode] = useConfirm();
  useEffect(() => { onChange?.(p); }, [p, onChange]);
  const [note, setNote] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useSafeTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const phase = useActionPhase(pending, msg);
  const [which, setWhich] = useState<"draft" | "publish">("publish");
  // one workout at a time, picked from the tabs along the top
  const [tab, setTab] = useState(0);
  const cur = Math.min(tab, Math.max(0, p.workouts.length - 1));
  const known = useMemo(() => new Set(library.map((e) => e.id)), [library]);
  const problems = programmeProblems(p, (id) => known.has(id));
  const byPattern = useMemo(() => {
    const m = new Map<string, Ex[]>();
    for (const e of library) m.set(e.pattern, [...(m.get(e.pattern) ?? []), e]);
    return [...m.entries()];
  }, [library]);

  const edit = (fn: (b: ProgrammeBody) => ProgrammeBody) => { setP((b) => fn(structuredClone(b))); setDirty(true); setMsg({}); };
  const editW = (wi: number, fn: (w: ProgrammeBody["workouts"][number]) => void) => edit((b) => { fn(b.workouts[wi]!); return b; });
  const editE = (wi: number, ei: number, fn: (e: ProgrammeExercise) => void) => editW(wi, (w) => fn(w.exercises[ei]!));
  const editS = (wi: number, ei: number, si: number, fn: (s: ProgrammeSet) => void) => editE(wi, ei, (e) => fn(e.sets[si]!));
  const num = (v: string) => (v.trim() === "" ? undefined : Number(v));

  const save = (publish: boolean) => { setWhich(publish ? "publish" : "draft"); setMsg({}); start(async () => {
    if (template) {
      const t = await saveProgrammeTemplateAction(template.id, p, publish);
      if (!t.ok) { emit("warning"); setMsg({ error: t.error }); return; }
      setDirty(false);
      setMsg({});
      toast(!publish ? { title: "Draft saved", body: "Only you can see it." }
        : t.unchanged ? { title: `Still v${t.version}`, body: "Nothing's changed since you last saved it." }
        : { title: `Saved as v${t.version}`, body: "Clients get it when you apply it." });
      router.refresh();
      return;
    }
    const r = await saveProgrammeAction(clientId, p, publish, note);
    if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
    setDirty(false);
    setMsg({ ok: publish ? `Published as v${r.version}. ${clientName} gets it next time they open a workout.` : "Draft saved. Only you can see it." });
    router.refresh();
  }); };

  return (
    <div>
      {confirmNode}
      <div className="lv-card">
        <div className="lv-fields">
          <label>Programme name<input value={p.name} maxLength={80} onChange={(e) => edit((b) => ({ ...b, name: e.target.value }))} /></label>
          <label>Shortest session they can fit it to (min)<input inputMode="numeric" value={p.timeFit.minMinutes} onChange={(e) => edit((b) => ({ ...b, timeFit: { ...b.timeFit, minMinutes: Number(e.target.value) || 0 } }))} /></label>
        </div>
        <div className="lv-f" style={{ marginTop: 12 }}>When short on time, they can use:</div>
        <div className="lv-acts" style={{ marginTop: 6 }}>
          {FIT_ORDER.map((m) => (
            <label key={m} className="lv-check">
              <input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={p.timeFit.allowed.includes(m)}
                onChange={(e) => edit((b) => ({ ...b, timeFit: { ...b.timeFit, allowed: e.target.checked ? FIT_ORDER.filter((x) => x === m || b.timeFit.allowed.includes(x)) : b.timeFit.allowed.filter((x) => x !== m) } }))} />
              {METHOD_COPY[m].title}
            </label>
          ))}
        </div>
        <p className="t-xs dim" style={{ marginBottom: 0 }}>Warm-ups and top sets are never cut, and at least two working sets stay.</p>
      </div>

      <div className="wk-tabs" role="tablist" aria-label="Workouts">
        {p.workouts.map((w, wi) => (
          <button key={wi} type="button" role="tab" data-day={(wi % 5) + 1} aria-selected={wi === cur} onClick={() => setTab(wi)}>
            <span className="wk-tab-n" aria-hidden>{wi + 1}</span><span className="wk-tab-t">{w.title || `Workout ${wi + 1}`}</span>
          </button>
        ))}
        <button type="button" className="wk-tab-add" onClick={() => { edit((b) => ({ ...b, workouts: [...b.workouts, { title: `Workout ${b.workouts.length + 1}`, exercises: [] }] })); setTab(p.workouts.length); }}>+ Add workout</button>
      </div>
      {p.workouts.map((w, wi) => wi !== cur ? null : (
        <section key={wi} role="tabpanel" className="pg-w" data-day={(wi % 5) + 1} aria-label={w.title || `Workout ${wi + 1}`}>
          <div className="pg-wh">
            <span className="pg-day" aria-hidden>{wi + 1}</span>
            <label className="pg-f pg-wt"><span className="pg-fl">Workout {wi + 1}</span>
              <input aria-label="Workout name" placeholder={`Workout ${wi + 1}`} value={w.title} maxLength={60} onChange={(e) => editW(wi, (x) => { x.title = e.target.value; })} />
            </label>
            <label className="pg-f pg-ws"><span className="pg-fl">Subtitle</span>
              <input aria-label="Subtitle" placeholder="Optional, like Chest and back" value={w.subtitle ?? ""} maxLength={60} onChange={(e) => editW(wi, (x) => { x.subtitle = e.target.value || undefined; })} />
            </label>
            <div className="pg-tools">
              <button className="lv-ico" aria-label={`Move ${w.title || `Workout ${wi + 1}`} up`} title="Move up" onClick={() => { edit((b) => ({ ...b, workouts: move(b.workouts, wi, -1) })); setTab(Math.max(0, wi - 1)); }}><Up /></button>
              <button className="lv-ico" aria-label={`Move ${w.title || `Workout ${wi + 1}`} down`} title="Move down" onClick={() => { edit((b) => ({ ...b, workouts: move(b.workouts, wi, 1) })); setTab(Math.min(p.workouts.length - 1, wi + 1)); }}><Down /></button>
              <button className="lv-x" onClick={async () => { if (await ask({ title: `Remove ${w.title || `Workout ${wi + 1}`}?`, body: "It comes out of this draft. Nothing changes for the client until you publish.", yes: "Remove it", no: "Keep it" })) edit((b) => ({ ...b, workouts: b.workouts.filter((_, i) => i !== wi) })); }}>Remove workout</button>
            </div>
          </div>
          {w.exercises.length === 0 && <p className="pg-empty">No exercises yet. Add the first one below.</p>}
          {w.exercises.map((e, ei) => {
            const sum = summariseSets(e.sets);
            return (
            <div key={ei} className="pg-ex">
              <div className="pg-exh">
                <span className="pg-exn" aria-hidden>{ei + 1}</span>
                <label className="pg-f pg-exs"><span className="pg-fl">Exercise {ei + 1}</span>
                  <select aria-label="Exercise" value={e.exerciseId} onChange={(ev) => editE(wi, ei, (x) => { x.exerciseId = ev.target.value; })}>
                    {!known.has(e.exerciseId) && <option value={e.exerciseId}>Pick an exercise</option>}
                    {byPattern.map(([pat, exs]) => (
                      <optgroup key={pat} label={PATTERN_LABEL[pat] ?? pat}>{exs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
                    ))}
                  </select>
                </label>
                <label className="pg-f pg-ssg"><span className="pg-fl">Superset</span>
                  <select aria-label="Superset" value={e.supersetGroup ?? ""} onChange={(ev) => editE(wi, ei, (x) => { x.supersetGroup = ev.target.value || undefined; })}>
                    <option value="">None</option>{["A", "B", "C", "D", "E", "F"].map((g) => <option key={g} value={g}>Group {g}</option>)}
                  </select>
                </label>
                <div className="pg-tools">
                  <button className="lv-ico" aria-label="Move up" title="Move up" onClick={() => editW(wi, (x) => { x.exercises = move(x.exercises, ei, -1); })}><Up /></button>
                  <button className="lv-ico" aria-label="Move down" title="Move down" onClick={() => editW(wi, (x) => { x.exercises = move(x.exercises, ei, 1); })}><Down /></button>
                  <button className="lv-x" onClick={() => editW(wi, (x) => { x.exercises = x.exercises.filter((_, i) => i !== ei); })}>Remove</button>
                </div>
              </div>
              {e.sets.length > 0 && (
                <div className="pg-sum" aria-label="Summary">
                  {sum.kinds.map((k) => <span key={k.type} className="set-chip" data-set={k.type}>{k.text}</span>)}
                  {sum.reps && <span className="pg-sumt">{sum.reps}</span>}
                  {sum.rest && <span className="pg-sumt">{sum.rest}</span>}
                </div>
              )}
              <label className="pg-f pg-note"><span className="pg-fl">Note for {template ? "the client" : clientName.trim().split(/\s+/)[0]}</span>
                <GrowText placeholder="Optional: tempo, setup, what to feel" value={e.note ?? ""} maxLength={300} onChange={(v) => editE(wi, ei, (x) => { x.note = v || undefined; })} />
              </label>
              <div className="pg-sets">
                <div className="pg-set pg-hd" aria-hidden><span>Set</span><span>Type</span><span>Reps</span><span>Reps in reserve</span><span>Rest</span><span>Drop from top set</span><span /></div>
                {e.sets.map((s, si) => (
                  <div key={si} className="pg-set" data-set={s.type}>
                    <span className="pg-sn"><span className="pg-snl">Set </span>{si + 1}</span>
                    <label className="pg-f pg-type"><span className="pg-fl">Type</span>
                      <select aria-label="Set type" value={s.type} onChange={(ev) => editS(wi, ei, si, (x) => { x.type = ev.target.value as ProgrammeSet["type"]; if (x.type !== "backoff") delete x.loadDropFromTop; })}>
                        {SET_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                      </select>
                    </label>
                    <div className="pg-f pg-rp"><span className="pg-fl">Reps</span>
                      <span className="pg-reps">
                        <Step label="Reps from" value={s.repsMin} min={1} max={100} onSet={(v) => editS(wi, ei, si, (x) => { x.repsMin = v; if (x.repsMax < v) x.repsMax = v; })}>
                          <input aria-label="Reps from" className="num" inputMode="numeric" value={s.repsMin} onChange={(ev) => editS(wi, ei, si, (x) => { x.repsMin = Number(ev.target.value) || 0; })} />
                        </Step>
                        <span aria-hidden>to</span>
                        <Step label="Reps to" value={s.repsMax} min={1} max={100} onSet={(v) => editS(wi, ei, si, (x) => { x.repsMax = v; if (x.repsMin > v) x.repsMin = v; })}>
                          <input aria-label="Reps to" className="num" inputMode="numeric" value={s.repsMax} onChange={(ev) => editS(wi, ei, si, (x) => { x.repsMax = Number(ev.target.value) || 0; })} />
                        </Step>
                      </span>
                    </div>
                    <div className="pg-f pg-rir"><span className="pg-fl">Reps in reserve</span>
                      <Step label="Reps in reserve" value={s.rir} min={0} max={6} onSet={(v) => editS(wi, ei, si, (x) => { x.rir = v; })}>
                        <input aria-label="Reps in reserve" className="num" inputMode="decimal" placeholder="–" value={s.rir ?? ""} onChange={(ev) => editS(wi, ei, si, (x) => { const v = num(ev.target.value); if (v == null) delete x.rir; else x.rir = v; })} />
                      </Step>
                    </div>
                    <label className="pg-f pg-rest"><span className="pg-fl">Rest</span>
                      <select aria-label="Rest" value={s.restSeconds ?? ""} onChange={(ev) => editS(wi, ei, si, (x) => { const v = num(ev.target.value); if (v == null) delete x.restSeconds; else x.restSeconds = v; })}>
                        <option value="">–</option>
                        {[...new Set([...RESTS, ...(s.restSeconds != null ? [s.restSeconds] : [])])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{restWord(r)}</option>)}
                      </select>
                    </label>
                    <label className={`pg-f pg-drop ${s.type !== "backoff" ? "pg-off" : ""}`}><span className="pg-fl">Drop from top set</span>
                      <span className="pg-unit"><input aria-label="Drop from top set, percent" className="num" inputMode="numeric" disabled={s.type !== "backoff"} placeholder={s.type === "backoff" ? "10" : "–"} value={s.loadDropFromTop != null ? Math.round(-s.loadDropFromTop * 100) : ""}
                        onChange={(ev) => editS(wi, ei, si, (x) => { const v = num(ev.target.value); if (v == null) delete x.loadDropFromTop; else x.loadDropFromTop = -Math.abs(v) / 100; })} /><i aria-hidden>%</i></span>
                    </label>
                    <button className="lv-ico pg-rm" aria-label={`Remove set ${si + 1}`} title="Remove set" onClick={() => editE(wi, ei, (x) => { x.sets = x.sets.filter((_, i) => i !== si); })}><Cross /></button>
                  </div>
                ))}
                <div><button className="lv-x pg-add" onClick={() => editE(wi, ei, (x) => { x.sets.push(x.sets.length ? { ...x.sets[x.sets.length - 1]! } : workingSet()); })}>+ Add set</button></div>
              </div>
            </div>
            );
          })}
          <div className="pg-wf">
            <button className="btn btn-line" onClick={() => editW(wi, (x) => { x.exercises.push({ exerciseId: "", sets: [workingSet(), workingSet(), workingSet()] }); })}>+ Add exercise</button>
          </div>
        </section>
      ))}

      <div className="lv-card pg-savebar" style={{ marginTop: 20 }}>
        {problems.length > 0 && <p className="lv-msg err" style={{ marginTop: 0 }}>{template ? "Before you save a version" : "Before you publish"}: {problems.slice(0, 3).join(" ")}{problems.length > 3 ? ` (+${problems.length - 3} more)` : ""}</p>}
        <div className="lv-acts">
          {!template && <input style={{ flex: 1, minWidth: 200 }} placeholder="What changed (for your records, optional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
          <SubmitButton type="button" className="btn btn-line" phase={which === "draft" ? phase : "idle"} disabled={which === "draft" && phase !== "idle" ? false : pending || !dirty} onClick={() => save(false)} busyLabel="Saving…" doneLabel="Saved">Save draft</SubmitButton>
          <SubmitButton type="button" phase={which === "publish" ? phase : "idle"} disabled={which === "publish" && phase !== "idle" ? false : pending || problems.length > 0} onClick={() => save(true)} busyLabel={template ? "Saving…" : "Publishing…"} doneLabel={template ? "Saved" : "Published"}>{template ? `Save as v${(publishedVersion ?? 0) + 1}` : publishedVersion ? `Publish v${publishedVersion + 1}` : "Publish"}</SubmitButton>
          {hasDraft && <button className="btn btn-ghost" disabled={pending} onClick={async () => {
            if (!(await ask({ title: "Throw away the draft?", body: "Everything since the last published version goes. This can't be undone.", yes: "Throw it away", no: "Keep the draft" }))) return;
            start(async () => { if (template) await discardTemplateDraftAction(template.id); else await discardDraftAction(clientId); setDirty(false); router.refresh(); location.reload(); });
          }}>Throw away draft</button>}
        </div>
        {msg.error && <p className="lv-msg err">{msg.error}</p>}
        {msg.ok && <p className="lv-msg ok">{msg.ok}</p>}
      </div>
    </div>
  );
}
