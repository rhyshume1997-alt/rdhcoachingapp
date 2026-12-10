"use client";

import { useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import type { MapArea, MapStop, RoadmapMap } from "@/domain/coaching/roadmap-map";
import "./game.css";

const PER_ROW = 4;
const W = 320, ROW = 66, PAD_TOP = 40, R = 15;
const XS = [40, 120, 200, 280];
const fmt = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Where stop i sits: rows go left to right, then right to left, like a path down the page. */
function at(i: number) {
  const row = Math.floor(i / PER_ROW), col = i % PER_ROW;
  return { x: XS[row % 2 === 0 ? col : PER_ROW - 1 - col]!, y: PAD_TOP + row * ROW };
}

function segment(i: number): string {
  const a = at(i), b = at(i + 1);
  if (a.y === b.y) return `M${a.x} ${a.y} L${b.x} ${b.y}`;
  const out = a.x > W / 2 ? 34 : -34; // round the end of the row
  return `M${a.x} ${a.y} C${a.x + out} ${a.y} ${b.x + out} ${b.y} ${b.x} ${b.y}`;
}

const SAY: Record<MapStop["state"], string> = {
  lit: "Every planned session done. Lit.",
  passed: "Passed. Not every planned session, and that's fine: it never takes anything away.",
  settling: "Settling in. The first two weeks of a phase are never judged.",
  here: "You are here. Get this week's planned sessions done and it lights up.",
  ahead: "Still to come.",
};

/**
 * The roadmap as a path to the goal. Each phase is an area, each week a stop. Weeks light up when
 * the planned sessions were done; nothing moves unless it's tapped.
 */
export function RoadmapMapView({ map }: { map: RoadmapMap }) {
  const { emit } = useFeedback();
  const here = map.areas.flatMap((a) => a.stops.map((s) => ({ a, s }))).find((x) => x.s.state === "here");
  const [picked, setPicked] = useState<{ a: MapArea; s: MapStop } | null>(here ?? null);
  return (
    <div className="gm-map">
      <p className="t-s muted" style={{ margin: 0 }}><b className="num">{map.lit}</b> of {map.total} weeks lit so far. A week lights up when its planned sessions are done.</p>
      {map.areas.map((a, ai) => {
        const rows = Math.ceil(a.stops.length / PER_ROW);
        const h = PAD_TOP + (rows - 1) * ROW + R + 12;
        return (
          <section key={a.id} className="gm-area" aria-label={`${a.title}, ${a.kind}`}>
            <div className="gm-area-head"><span className="label">Phase {ai + 1} · {a.kind}</span><span className="t">{a.title}</span><span className="d num">{fmt(a.startsOn)} to {fmt(a.endsOn)}</span></div>
            <svg viewBox={`0 0 ${W} ${h}`} role="list" aria-label={`${a.stops.length} weeks`}>
              {a.stops.slice(0, -1).map((s, i) => {
                const reached = a.stops[i + 1]!.state !== "ahead";
                return <path key={i} d={segment(i)} fill="none" stroke={reached ? "var(--accent)" : "var(--line-3)"} strokeWidth={reached ? 4 : 2} strokeDasharray={reached ? undefined : "4 6"} strokeLinecap="round" />;
              })}
              {a.stops.map((s, i) => {
                const p = at(i);
                const on = picked?.s === s;
                return (
                  <g key={s.week} className="gm-stop" role="listitem" tabIndex={0} aria-label={`Week ${s.week}, ${fmt(s.from)}: ${SAY[s.state]}`}
                    onClick={() => { emit("selection"); setPicked({ a, s }); }}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); emit("selection"); setPicked({ a, s }); } }}>
                    {s.state === "here" && <text className="gm-here-tag" x={p.x} y={p.y - R - 9} fill="var(--accent-ink)">You</text>}
                    <circle cx={p.x} cy={p.y} r={s.state === "here" ? R + 3 : R}
                      fill={s.state === "lit" ? "var(--accent)" : s.state === "ahead" ? "var(--bg)" : s.state === "here" ? "var(--bg)" : "var(--raise)"}
                      stroke={s.state === "lit" ? "var(--accent)" : s.state === "here" ? "var(--accent-ink)" : "var(--line-3)"}
                      strokeWidth={s.state === "here" ? 3 : on ? 2.5 : 1.5}
                      strokeDasharray={s.state === "ahead" ? "3 4" : undefined} />
                    {s.state === "lit"
                      ? <path d={`M${p.x - 6} ${p.y + 0.5} l4 4 l8 -9`} fill="none" stroke="var(--on-accent)" strokeWidth={2.6} strokeLinecap="square" />
                      : <text x={p.x} y={p.y} fill={s.state === "here" ? "var(--accent-ink)" : s.state === "ahead" ? "var(--muted-2)" : "var(--muted)"}>{s.week}</text>}
                  </g>
                );
              })}
            </svg>
          </section>
        );
      })}
      {map.goal && (
        <div className="gm-goal">
          <span className="flag" aria-hidden>
            <svg width="16" height="18" viewBox="0 0 16 18"><path d="M3 1v16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><path d="M4 2h9l-2.5 3.5L13 9H4z" fill="currentColor" /></svg>
          </span>
          <span><span className="t" style={{ display: "block" }}>{map.goal.title}</span><span className="s num">The end of the path · {fmt(map.goal.on)}</span></span>
        </div>
      )}
      <p className="gm-stop-info" aria-live="polite">
        {picked ? <><b>Week {picked.s.week} of {picked.a.title}</b>, {fmt(picked.s.from)} to {fmt(picked.s.to)}{picked.s.planned ? <> · <span className="num">{picked.s.done} of {picked.s.planned}</span> planned sessions</> : null}. {SAY[picked.s.state]}</> : "Tap a week to see it."}
      </p>
      <div className="gm-legend" aria-hidden><span><i className="lit" />Lit</span><span><i className="passed" />Passed</span><span><i className="ahead" />To come</span></div>
    </div>
  );
}
