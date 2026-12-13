"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useConfirm } from "@/components/ui/Confirm";
import { PHASE_LABEL, roadmapProblems, type Roadmap } from "@/domain/coaching/roadmap";
import { planProblems, readRoadmapSheet, roadmapWeekStarts, SPAN_LABEL, type RoadmapPlan, type RoadmapSpan, type SheetImport, type SpanKind } from "@/domain/coaching/roadmap-plan";
import { importRoadmapSheetAction, saveRoadmapPlanAction } from "@/server/actions/coach";
import "./roadmap-plan.css";

const fmt = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const lines = (v: string) => v.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const SPAN_KIND: Record<SpanKind, string> = { month: "Month", quarter: "Quarter", year: "Year" };
type Sheet = SheetImport & { name: string; problemsAll: string[]; csv: string };

/**
 * Rhys's week-by-week plan under a client's phases: goals and a target weight for each week, and
 * goals for each month, quarter and the year. A roadmap sheet (CSV) fills the lot in one go.
 */
export function LiveRoadmapPlan({ clientId, first, roadmap, plan, showWeight }: { clientId: string; first: string; roadmap: Roadmap | null; plan: RoadmapPlan; showWeight: boolean }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [ask, confirmNode] = useConfirm();
  const [pending, start] = useSafeTransition();
  const file = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  // the editor's copy: one entry per week of the roadmap, as text
  const weeks = useMemo(() => (roadmap ? roadmapWeekStarts(roadmap) : []), [roadmap]);
  const init = () => Object.fromEntries(plan.weeks.map((w) => [w.weekStart, { kg: w.targetKg == null ? "" : String(w.targetKg), text: w.points.join("\n") }]));
  const [wk, setWk] = useState<Record<string, { kg: string; text: string }>>(init);
  const [spans, setSpans] = useState<(RoadmapSpan & { text: string })[]>(() => plan.spans.map((s) => ({ ...s, text: s.points.join("\n") })));
  const [dirty, setDirty] = useState(false);
  const touch = () => { setDirty(true); setMsg({}); };
  // after a save or a sheet, the page sends what's stored now: start again from it unless Rhys is mid-edit
  useEffect(() => {
    if (dirty) return;
    setWk(Object.fromEntries(plan.weeks.map((w) => [w.weekStart, { kg: w.targetKg == null ? "" : String(w.targetKg), text: w.points.join("\n") }])));
    setSpans(plan.spans.map((s) => ({ ...s, text: s.points.join("\n") })));
  }, [plan]);

  async function read(f: File | undefined) {
    if (!f) return;
    setMsg({});
    const text = await f.text();
    const r = readRoadmapSheet(text);
    setSheet({ ...r, name: f.name, problemsAll: [...new Set([...r.problems, ...roadmapProblems(r.roadmap), ...planProblems(r.plan)])], csv: text });
  }
  const bringIn = async () => {
    if (!sheet) return;
    // ask first, outside the transition: the dialog has to show while we wait
    if (roadmap && !(await ask({ title: `Replace ${first}'s roadmap?`, body: `The phases, weekly goals and targets from ${sheet.name} take the place of what's there now. ${first} sees it straight away.`, yes: "Replace it", no: "Keep what's there" }))) return;
    start(() => bringInNow(sheet));
  };
  const bringInNow = async (sheet: Sheet) => {
    const r = await importRoadmapSheetAction(clientId, sheet.csv);
    if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
    emit("success");
    setSheet(null);
    setDirty(false);
    setMsg({ ok: `Brought in ${r.phases} phase${r.phases === 1 ? "" : "s"} and ${r.weeks} weeks. ${first} sees it now.` });
    router.refresh();
  };

  const draft = (): RoadmapPlan => ({
    weeks: [
      ...weeks.map((w) => ({ weekStart: w.weekStart, targetKg: wk[w.weekStart]?.kg.trim() ? Number(wk[w.weekStart]!.kg.replace(",", ".")) : null, points: lines(wk[w.weekStart]?.text ?? "") })),
      // weeks outside the phases stay as they were
      ...plan.weeks.filter((w) => !weeks.some((x) => x.weekStart === w.weekStart)),
    ],
    spans: spans.map(({ text, ...s }) => ({ ...s, points: lines(text) })),
  });
  const save = () => start(async () => {
    const r = await saveRoadmapPlanAction(clientId, draft());
    if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
    emit("success");
    setDirty(false);
    setMsg({ ok: `Saved. ${first} sees it now.` });
    router.refresh();
  });

  const byPhase = useMemo(() => {
    const out: { id: string; title: string; kind: string; rows: typeof weeks }[] = [];
    for (const w of weeks) {
      const last = out.at(-1);
      if (last?.id === w.phase.id) last.rows.push(w); else out.push({ id: w.phase.id, title: w.phase.title, kind: w.phase.kind, rows: [w] });
    }
    return out;
  }, [weeks]);

  return (
    <div className="rp">
      {confirmNode}
      <h2 className="d-s">Bring in a roadmap sheet</h2>
      <p className="lv-lead" style={{ marginTop: 6 }}>
        Your Client Roadmap sheet, as it is. In Google Sheets: File, Download, Comma-separated values. It reads the phases, rate,
        target weight and the weekly, monthly, quarterly and yearly goals. You see it all before anything&apos;s saved.
      </p>
      <div className="lv-acts" style={{ marginTop: 10 }}>
        <button className="btn btn-line" onClick={() => file.current?.click()}>Choose the CSV</button>
        <input ref={file} type="file" accept=".csv,text/csv,text/plain" hidden aria-label="Roadmap sheet" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
      </div>

      {sheet && (
        <section className="lv-card" aria-label="From the sheet" style={{ marginTop: 12 }}>
          <div className="label">From {sheet.name}</div>
          {sheet.problemsAll.length > 0 && <p className="lv-msg err" role="alert">{sheet.problemsAll.join(" ")}</p>}
          <p style={{ margin: "8px 0" }}><b>{sheet.roadmap.phases.length}</b> phases · <b>{sheet.rows}</b> weeks · <b>{sheet.plan.spans.length}</b> month, quarter and year blocks</p>
          <ol className="rp-prev">
            {sheet.roadmap.phases.map((p, i) => {
              const w = p.aims.find((a) => a.kind === "weight");
              return (
                <li key={i} data-phase={p.kind}>
                  <b>{p.title}</b> <span className="muted">{PHASE_LABEL[p.kind]} · from {fmt(p.startsOn)} · {p.weeks} weeks</span>
                  {w && w.kind === "weight" && <span className="muted"> · weight {w.minPctPerWeek}% to {w.maxPctPerWeek}% a week</span>}
                </li>
              );
            })}
          </ol>
          <p className="t-xs muted">Each phase gets sessions, weight trend and check-ins as its aims. The weight range is your kg a week as a % of their weight, give or take 0.25%. Change any of it above after.</p>
          <div className="lv-acts" style={{ marginTop: 10 }}>
            <button className="btn btn-accent" disabled={pending || sheet.problemsAll.length > 0 || !sheet.roadmap.phases.length} onClick={() => void bringIn()}>{pending ? "Bringing it in…" : roadmap ? `Replace ${first}'s roadmap with this` : "Bring it in"}</button>
            <button className="lv-x" onClick={() => setSheet(null)}>Cancel</button>
          </div>
        </section>
      )}
      {msg.ok && <p className="lv-msg ok" role="status">{msg.ok}</p>}
      {msg.error && <p className="lv-msg err" role="alert">{msg.error}</p>}

      {roadmap && (
        <>
          <h2 className="d-s" style={{ marginTop: 32 }}>Week by week</h2>
          <p className="lv-lead" style={{ marginTop: 6 }}>
            What {first} sees for each week: a few goals, one per line, and the weight you&apos;re aiming for.
            {showWeight ? "" : ` Target weights stay hidden from ${first} while the weight trend aim is off.`} Your own words always show, so leave kilos out of them if {first} shouldn&apos;t see any.
          </p>
          {byPhase.map((ph) => (
            <details key={ph.id} className="rp-ph" data-phase={ph.kind} open={ph.rows.some((r) => r.weekStart <= today() && today() < addWeek(r.weekStart))}>
              <summary><span className="rp-ph-t">{ph.title}</span><span className="muted"> · {ph.rows.length} {ph.rows.length === 1 ? "week" : "weeks"} from {fmt(ph.rows[0]!.weekStart)}</span></summary>
              {ph.rows.map((r) => (
                <div key={r.weekStart} className="rp-wk">
                  <div className="rp-wk-d"><b>Week {r.weekNo}</b><span>{fmt(r.weekStart)}</span></div>
                  <label className="rp-f"><span>Target weight</span>
                    <span className="rp-unit"><input inputMode="decimal" aria-label={`Target weight, week of ${fmt(r.weekStart)}`} value={wk[r.weekStart]?.kg ?? ""} placeholder="–"
                      onChange={(e) => { setWk((m) => ({ ...m, [r.weekStart]: { text: m[r.weekStart]?.text ?? "", kg: e.target.value } })); touch(); }} /><i>kg</i></span>
                  </label>
                  <label className="rp-f rp-goals"><span>Goals for the week</span>
                    <textarea rows={3} aria-label={`Goals, week of ${fmt(r.weekStart)}`} value={wk[r.weekStart]?.text ?? ""} placeholder="One per line"
                      onChange={(e) => { setWk((m) => ({ ...m, [r.weekStart]: { kg: m[r.weekStart]?.kg ?? "", text: e.target.value } })); touch(); }} />
                  </label>
                </div>
              ))}
            </details>
          ))}

          <h2 className="d-s" style={{ marginTop: 32 }}>Month, quarter and year</h2>
          <p className="lv-lead" style={{ marginTop: 6 }}>The bigger picture {first} sees under this week. Each block starts on a week and runs as long as you say.</p>
          {spans.map((s, i) => (
            <div key={i} className="lv-card rp-span">
              <div className="rp-span-top">
                <label className="rp-f"><span>Block</span>
                  <select value={s.kind} onChange={(e) => { setSpans((xs) => xs.map((x, j) => (j === i ? { ...x, kind: e.target.value as SpanKind } : x))); touch(); }}>
                    {(Object.keys(SPAN_KIND) as SpanKind[]).map((k) => <option key={k} value={k}>{SPAN_KIND[k]}</option>)}
                  </select>
                </label>
                <label className="rp-f"><span>Name</span>
                  <input value={s.title} maxLength={60} placeholder={SPAN_LABEL[s.kind]} onChange={(e) => { setSpans((xs) => xs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x))); touch(); }} />
                </label>
                <label className="rp-f"><span>Starts</span>
                  <select value={s.startsOn} onChange={(e) => { setSpans((xs) => xs.map((x, j) => (j === i ? { ...x, startsOn: e.target.value } : x))); touch(); }}>
                    {!weeks.some((w) => w.weekStart === s.startsOn) && <option value={s.startsOn}>{fmt(s.startsOn)}</option>}
                    {weeks.map((w) => <option key={w.weekStart} value={w.weekStart}>{fmt(w.weekStart)}</option>)}
                  </select>
                </label>
                <label className="rp-f"><span>Weeks</span>
                  <input inputMode="numeric" value={s.weeks} onChange={(e) => { setSpans((xs) => xs.map((x, j) => (j === i ? { ...x, weeks: Number(e.target.value) || 0 } : x))); touch(); }} />
                </label>
                <button className="lv-x" onClick={() => { setSpans((xs) => xs.filter((_, j) => j !== i)); touch(); }}>Remove</button>
              </div>
              <label className="rp-f rp-goals"><span>Goals</span>
                <textarea rows={4} value={s.text} placeholder="One per line" onChange={(e) => { setSpans((xs) => xs.map((x, j) => (j === i ? { ...x, text: e.target.value } : x))); touch(); }} />
              </label>
            </div>
          ))}
          <div className="lv-acts">
            <button className="btn btn-line" onClick={() => { setSpans((xs) => [...xs, { id: "x", kind: "month", startsOn: weeks.find((w) => w.weekStart <= today() && today() < addWeek(w.weekStart))?.weekStart ?? weeks[0]!.weekStart, weeks: 4, title: "", points: [], text: "" }]); touch(); }}>+ Add a block</button>
          </div>

          <div className="lv-acts rp-save">
            <button className="btn btn-accent" disabled={pending || !dirty} onClick={save}>{pending ? "Saving…" : "Save week by week"}</button>
            {dirty && <span className="t-s muted">Not saved yet.</span>}
          </div>
        </>
      )}
    </div>
  );
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const addWeek = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
