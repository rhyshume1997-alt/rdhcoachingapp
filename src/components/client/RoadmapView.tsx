"use client";

import { Empty, List, ListRow, PageHeader, backTo } from "@/components/client/ui/Ui";
import type { ReactNode } from "react";
import { ClientShell } from "./ClientShell";
import "./plans.css";
import "./from-rhys.css";
import { ProgressBar } from "@/components/motion/primitives";
import { RoadmapMapView } from "./game/RoadmapMapView";
import type { RoadmapMap } from "@/domain/coaching/roadmap-map";
import { endsOn, OVERALL_LABEL, PHASE_LABEL, phaseState, STATUS_LABEL, type AimResult, type Overall, type Phase, type Roadmap } from "@/domain/coaching/roadmap";

export const fmtShort = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });

export interface RoadmapViewProps {
  roadmap: Roadmap | null;
  current: Phase | null;
  week: number;
  results: AimResult[];
  overall: Overall;
  today: string;
  hydrated: boolean;
  live?: boolean;
  progressHref: string;
  protoBar?: ReactNode;
  /** the roadmap as a path to the goal (live) */
  map?: RoadmapMap | null;
}

/** The client's roadmap: where they are, whether it's working, and what's next. */
export function RoadmapView({ roadmap: r, current, week, results, overall: o, today, hydrated, live = false, progressHref, protoBar, map }: RoadmapViewProps) {
  return (
    <ClientShell active="progress" live={live}>
      {protoBar}
      <PageHeader back={backTo("progress", !!live)} eyebrow="Your roadmap" title={current ? current.title : "Your plan"} lede={current?.goal} />

      {!hydrated ? <div style={{ minHeight: 420 }} /> : !r ? (
        <section className="section"><Empty>Rhys hasn&apos;t put your roadmap in yet. It&apos;ll show here once it&apos;s done.</Empty></section>
      ) : (
        <>
          {current && (
            <section className="section" aria-label="This phase">
              <div className="rm-now">
                <div className="rm-now-top">
                  <span className="num t-s muted">Week {week} of {current.weeks} · ends {fmtShort(endsOn(current))}</span>
                  <span className={`rm-overall s-${o}`}>{OVERALL_LABEL[o]}</span>
                </div>
                <ProgressBar value={week} max={current.weeks} height={3} label="Phase progress" />
                <p className="rm-why">{OVERALL_COPY[o]}</p>
              </div>
              <ul className="rm-aims" aria-label="How it's going">
                {results.map((x) => <AimRow key={x.aim.id} r={x} early={o === "early"} />)}
              </ul>
              <p className="pg-how">Judged on your last two full weeks, so one off day doesn&apos;t change anything. Doing extra doesn&apos;t count for more.</p>
            </section>
          )}

          {map && map.areas.length > 0 && (
            <>
              <div className="sec-gap" />
              <section className="section" aria-label="Your path">
                <div className="sec-head"><span className="label">Your path</span></div>
                <RoadmapMapView map={map} />
              </section>
            </>
          )}

          <div className="sec-gap" />
          <section className="section" aria-label="All phases">
            <div className="sec-head"><span className="label">The plan</span></div>
            <ol className="rm-phases">
              {[...r.phases].sort((a, b) => a.startsOn.localeCompare(b.startsOn)).map((p) => {
                const st = phaseState(p, today);
                return (
                  <li key={p.id} data-state={st}>
                    <div className="rm-ph-top">
                      <span className="rm-ph-t">{p.title}</span>
                      <span className="rm-ph-s">{st === "done" ? "Done" : st === "now" ? "Now" : "Next"}</span>
                    </div>
                    <div className="rm-ph-d num">{PHASE_LABEL[p.kind]} · {fmtShort(p.startsOn)} to {fmtShort(endsOn(p))} · {p.weeks} weeks</div>
                    {p.goal && <div className="rm-ph-g">{p.goal}</div>}
                  </li>
                );
              })}
            </ol>
            <p className="pg-how">Rhys plans the phases and moves them when life gets in the way. That&apos;s normal.</p>
          </section>
          <div className="sec-gap" />
          <section className="section"><List><ListRow href={progressHref} title="Since you started" sub={live ? "Your lifts, then and now" : "Lifts then and now, Rhys's targets, milestones"} /></List></section>
        </>
      )}
      <div style={{ height: 32 }} />
    </ClientShell>
  );
}

const OVERALL_COPY = {
  on: "Everything's where Rhys wants it. Keep doing exactly this.",
  mostly: "Most of it's working. The ones marked close are the easiest wins this week.",
  look: "A couple of things have slipped. That's what this is for. Rhys will go through it with your check-in.",
  early: "It's early in the phase. Give it a couple of weeks and this fills in.",
} as const;

/** While the whole phase is too early to judge, the aims just say what they are: no dots, no "too early" on each. */
function AimRow({ r, early }: { r: AimResult; early: boolean }) {
  return (
    <li className={`rm-aim${early ? " rm-aim-early" : ""}`}>
      {!early && <span className={`rm-dot s-${r.status}`} aria-hidden />}
      <div>
        <div className="rm-aim-top"><span className="rt">{r.label}</span>{!early && <span className={`rm-st s-${r.status}`}>{STATUS_LABEL[r.status]}</span>}</div>
        <div className="rs num">{r.headline}</div>
        <div className="rm-detail">{r.detail}</div>
      </div>
    </li>
  );
}
