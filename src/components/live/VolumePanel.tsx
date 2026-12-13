"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import Link from "next/link";
import { useMemo, useState, type ComponentProps } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { blankProgramme, type ProgrammeBody } from "@/domain/coaching/programme";
import { MUSCLE_LABEL, type Muscle } from "@/domain/training/swaps";
import {
  DEFAULT_RANGE, doneSets, MUSCLES, plannedSets, rangeFor, rangeProblem, rate, setsText, volumeRows,
  type MuscleInfo, type VolumeRange, type VolumeRanges,
} from "@/domain/training/muscle-sets";
import { fmtDate } from "@/lib/dates";
import { saveRangesAction } from "@/server/actions/templates";
import { ProgrammeEditor } from "./ProgrammeEditor";
import "./templates.css";

/**
 * Weekly sets per muscle, Rhys's side only. Every colour comes with a word, so it never relies on
 * colour alone. Clients never see any of this: more volume is never something to aim for.
 */

const Tag = ({ rag, word }: { rag: string; word: string }) => <span className={`rag ${rag}`}>{word}</span>;

export function VolumePanel({ body, muscles, ranges }: { body: ProgrammeBody; muscles: Record<string, MuscleInfo>; ranges: VolumeRanges }) {
  const rows = useMemo(() => volumeRows(plannedSets(body, (id) => muscles[id]), ranges), [body, muscles, ranges]);
  const on = rows.filter((r) => r.rating.rag !== "none");
  const off = rows.filter((r) => r.rating.rag === "none");
  return (
    <aside className="vol" aria-label="Sets a week per muscle">
      <div className="label">Sets a week</div>
      {on.length === 0 ? <p className="t-xs dim" style={{ margin: "8px 0 0" }}>Add some sets and each muscle shows here.</p> : (
        <table className="vol-t">
          <tbody>
            {on.map((r) => (
              <tr key={r.muscle} data-muscle={r.muscle}>
                <th scope="row">{r.label}</th>
                <td className="num">{setsText(r.sets)}</td>
                <td><Tag rag={r.rating.rag} word={r.rating.word} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {off.length > 0 && <p className="vol-off"><span className="dim">Not trained:</span> {off.map((r) => r.label).join(", ")}</p>}
      <p className="t-xs dim vol-small">
        Each workout once a week. Warm-ups don&apos;t count. Secondary muscles count half. Only you see this.{" "}
        <Link className="lv-link" href="/rhys/volume">Change the ranges</Link>
      </p>
    </aside>
  );
}

/** The programme editor with the weekly sets panel beside it, updating as Rhys types. */
export function ProgrammeDesigner({ muscles, ranges, ...editor }: ComponentProps<typeof ProgrammeEditor> & { muscles: Record<string, MuscleInfo>; ranges: VolumeRanges }) {
  const [body, setBody] = useState<ProgrammeBody>(() => editor.initial ?? blankProgramme());
  return (
    <div className="pg-design">
      <div className="pg-main"><ProgrammeEditor {...editor} onChange={setBody} /></div>
      <VolumePanel body={body} muscles={muscles} ranges={ranges} />
    </div>
  );
}

/**
 * What a client actually did, per muscle per week, for the last 4 full weeks, against one week of
 * their published programme. By the exercise they did (after any swap). Worked out fresh each time.
 */
export function LoggedVolume({ weeks, sets, planned, muscles, ranges, name }: {
  weeks: string[]; sets: { week: string; exerciseId: string; n: number }[]; planned: ProgrammeBody | null;
  muscles: Record<string, MuscleInfo>; ranges: VolumeRanges; name: string;
}) {
  const lib = (id: string) => muscles[id];
  const plan = planned ? plannedSets(planned, lib) : {};
  const done = weeks.map((w) => doneSets(sets.filter((s) => s.week === w).map((s) => ({ exerciseId: s.exerciseId, type: "working", n: s.n })), lib));
  const shown = MUSCLES.filter((m) => (plan[m] ?? 0) > 0 || done.some((d) => (d[m] ?? 0) > 0) || rangeFor(ranges, m).mustTrain);
  if (!shown.length) return <p className="sub">Nothing logged in the last 4 weeks, and nothing planned yet.</p>;
  return (
    <div className="vol-weeks" role="region" aria-label={`${name}'s last 4 weeks, sets per muscle`}>
    <p className="swipe-hint">Slide the table sideways to see the rest →</p>
      <table className="lv-tab vol-wt">
        <thead>
          <tr><th scope="col">Muscle</th><th scope="col" className="num">Planned</th>{weeks.map((w) => <th key={w} scope="col" className="num">w/c {fmtDate(w)}</th>)}</tr>
        </thead>
        <tbody>
          {shown.map((m) => {
            const r = rangeFor(ranges, m);
            const p = plan[m] ?? 0;
            return (
              <tr key={m}>
                <th scope="row">{MUSCLE_LABEL[m]}</th>
                <td className="num">{p ? setsText(p) : <span className="dim">–</span>}</td>
                {done.map((d, i) => {
                  const n = d[m] ?? 0;
                  const g = rate(n, r);
                  return <td key={weeks[i]} className="num">{setsText(n)} <Tag rag={g.rag} word={g.word} /></td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="t-xs dim">Ticked-off sets from their logs, by the exercise they actually did. Warm-ups don&apos;t count; secondary muscles count half. Only you see this.</p>
    </div>
  );
}

const FIELDS: [keyof VolumeRange & ("redBelow" | "greenMin" | "greenMax" | "redAbove"), string][] = [
  ["redBelow", "Low under"], ["greenMin", "Good from"], ["greenMax", "Good to"], ["redAbove", "High over"],
];

/** Rhys's ranges: one default, and any muscle he wants different. */
export function VolumeRangesEditor({ initial }: { initial: VolumeRanges }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [r, setR] = useState<VolumeRanges>(initial);
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  const setAll = (k: keyof VolumeRange, v: number | boolean) => { setR((x) => ({ ...x, all: { ...x.all, [k]: v } })); setError(null); };
  const setM = (m: Muscle, next: VolumeRange | null) => {
    setR((x) => { const muscles = { ...x.muscles }; if (next) muscles[m] = next; else delete muscles[m]; return { ...x, muscles }; });
    setError(null);
  };
  const n = (v: string) => Number(v.replace(/\D/g, "") || 0);
  const row = (val: VolumeRange, onSet: (k: keyof VolumeRange, v: number | boolean) => void, label: string) => (
    <>
      {FIELDS.map(([k, what]) => <input key={k} className="num" inputMode="numeric" aria-label={`${label}: ${what.toLowerCase()}`} value={val[k]} onChange={(e) => onSet(k, n(e.target.value))} />)}
      <label className="lv-check"><input type="checkbox" checked={val.mustTrain} onChange={(e) => onSet("mustTrain", e.target.checked)} aria-label={`${label}: should be trained`} />Should be trained</label>
    </>
  );
  return (
    <div>
      <p className="lv-lead" style={{ marginTop: 0 }}>
        Red under the first number, amber up to the green range, green, amber up to the last number, red over it.
        A muscle on 0 sets shows as Not trained unless you tick Should be trained.
      </p>
      <div className="vol-scroll">
      <div className="vol-grid" role="group" aria-label="Ranges">
        <span className="th">Muscle</span>{FIELDS.map(([k, what]) => <span key={k} className="th">{what}</span>)}<span className="th" />
        <span className="m"><b>Every muscle</b></span>
        {row(r.all, setAll, "Every muscle")}
        {MUSCLES.map((m) => {
          const own = r.muscles[m];
          return (
            <div key={m} style={{ display: "contents" }}>
              <span className="m">{MUSCLE_LABEL[m]}{" "}
                <button className="lv-x" onClick={() => setM(m, own ? null : { ...r.all })}>{own ? "Use default" : "Set its own"}</button>
              </span>
              {own ? row(own, (k, v) => setM(m, { ...own, [k]: v }), MUSCLE_LABEL[m]) : <span className="dim t-xs" style={{ gridColumn: "span 5" }}>Same as every muscle</span>}
            </div>
          );
        })}
      </div>
      </div>
      <div className="lv-acts" style={{ marginTop: 14 }}>
        <button className="btn btn-accent" disabled={pending} onClick={() => {
          const bad = [r.all, ...Object.values(r.muscles)].map((x) => x && rangeProblem(x)).find(Boolean);
          if (bad) { emit("warning"); setError(bad); return; }
          start(async () => {
            const res = await saveRangesAction(r);
            if (!res.ok) { emit("warning"); setError(res.error); return; }
            emit("confirm");
            toast({ title: "Ranges saved", body: "The programme editor uses them now." });
          });
        }}>Save ranges</button>
        <button className="btn btn-ghost" disabled={pending} onClick={() => setR({ all: DEFAULT_RANGE, muscles: {} })}>Back to the starting ranges</button>
        {error && <span className="lv-msg err">{error}</span>}
      </div>
    </div>
  );
}
