"use client";

import { Empty, List, ListRow, PageHeader, backTo } from "@/components/client/ui/Ui";
import type { ReactNode } from "react";
import { ClientShell } from "./ClientShell";
import "./plans.css";
import "./from-rhys.css";
import { ProgressBar } from "@/components/motion/primitives";
import { RoadmapMapView } from "./game/RoadmapMapView";
import type { RoadmapMap } from "@/domain/coaching/roadmap-map";
import { addDays, endsOn, OVERALL_LABEL, PHASE_LABEL, phaseState, STATUS_LABEL, type AimResult, type Overall, type Phase, type Roadmap } from "@/domain/coaching/roadmap";
import { planNow, SPAN_LABEL, type GoalOnRoadmap, type RoadmapPlan } from "@/domain/coaching/roadmap-plan";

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
  /** Rhys's week-by-week goals and targets, and month, quarter and year goals (live) */
  plan?: RoadmapPlan;
  /** their goals, next to the phase each lands in (live) */
  goals?: GoalOnRoadmap[];
  goalsHref?: string;
}

const fmtDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const kg = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(n * 4 === Math.round(n * 4) ? 2 : 1).replace(/0$/, "")}kg`;

/** The client's roadmap: where they are, whether it's working, and what's next. */
export function RoadmapView({ roadmap: r, current, week, results, overall: o, today, hydrated, live = false, progressHref, protoBar, map, plan, goals, goalsHref }: RoadmapViewProps) {
  const now = plan ? planNow(plan, today) : { week: null, spans: [] };
  const weekOf = (d: string) => plan?.weeks.find((w) => w.weekStart === d);
  return (
    <ClientShell active="progress" live={live}>
      {protoBar}
      <PageHeader back={backTo("progress", !!live)} eyebrow="Your roadmap" title={current ? current.title : "Your plan"} lede={current?.goal} />

      {!hydrated ? <div style={{ minHeight: 420 }} /> : !r ? (
        <section className="section"><Empty>Rhys hasn&apos;t put your roadmap in yet. It&apos;ll show here once it&apos;s done.</Empty></section>
      ) : (
        <>
          {current && (
            <section className="section rm-this" aria-label="This week" data-phase={current.kind}>
              <div className="rm-this-top">
                <span className="rm-this-l">This week</span>
                <span className="num">Week {week} of {current.weeks}{now.week ? ` · from ${fmtDay(now.week.weekStart)}` : ""}</span>
              </div>
              {now.week?.targetKg != null && <p className="rm-target">Aiming for about <b className="num">{kg(now.week.targetKg)}</b> by the end of the week</p>}
              {now.week && now.week.points.length > 0 ? (
                <ul className="rm-points" aria-label="This week's goals">{now.week.points.map((x) => <li key={x}>{x}</li>)}</ul>
              ) : <p className="rm-why">Same as you&apos;ve been doing: your sessions, your food and your check-in.</p>}
            </section>
          )}

          {now.spans.length > 0 && (
            <>
              <div className="sec-gap" />
              <section className="section" aria-label="The bigger picture">
                <div className="sec-head"><span className="label">The bigger picture</span></div>
                <div className="rm-spans">
                  {now.spans.map((x) => (
                    <div key={x.id} className="rm-span">
                      <div className="rm-span-top"><span className="rm-span-l">{SPAN_LABEL[x.kind]}</span>{x.title && x.kind !== "year" && x.title.toLowerCase() !== SPAN_LABEL[x.kind].toLowerCase() && <span className="muted t-s">{x.title}</span>}</div>
                      <ul className="rm-points">{x.points.map((p) => <li key={p}>{p}</li>)}</ul>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          {current && (
            <section className="section" aria-label="This phase" style={{ marginTop: 28 }}>
              <div className="sec-head"><span className="label">How it&apos;s going</span></div>
              <div className="rm-now">
                <div className="rm-now-top">
                  <span className="num t-s muted">{current.title} ends {fmtShort(endsOn(current))}</span>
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

          {goals && goals.length > 0 && (
            <>
              <div className="sec-gap" />
              <section className="section" aria-label="Your goals on the roadmap">
                <div className="sec-head"><span className="label">Your goals on the way</span></div>
                <ul className="rm-goals">
                  {goals.map((g) => (
                    <li key={g.id}>
                      <div className="rm-goal-t">{g.title}{g.waiting && <span className="rm-wait">Waiting for Rhys</span>}</div>
                      {g.line && <div className="rm-detail">{g.line}</div>}
                    </li>
                  ))}
                </ul>
                {goalsHref && <List><ListRow href={goalsHref} title="Your goals" sub="Add one, or see how each is mapped out" /></List>}
              </section>
            </>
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
                const wks = Array.from({ length: p.weeks }, (_, i) => ({ n: i + 1, d: addDays(p.startsOn, i * 7) })).map((w) => ({ ...w, x: weekOf(w.d) })).filter((w) => w.x && (w.x.points.length || w.x.targetKg != null));
                return (
                  <li key={p.id} data-state={st} data-phase={p.kind}>
                    <div className="rm-ph-top">
                      <span className="rm-ph-t">{p.title}</span>
                      <span className="rm-ph-s">{st === "done" ? "Done" : st === "now" ? "Now" : "Next"}</span>
                    </div>
                    <div className="rm-ph-d num"><span className="rm-kind">{PHASE_LABEL[p.kind]}</span> {fmtShort(p.startsOn)} to {fmtShort(endsOn(p))} · {p.weeks} {p.weeks === 1 ? "week" : "weeks"}</div>
                    {p.goal && <div className="rm-ph-g">{p.goal}</div>}
                    {wks.length > 0 && (
                      <details className="rm-wks" open={st === "now"}>
                        <summary>{st === "now" ? "Week by week" : wks.length === 1 ? "See the week" : `See the ${wks.length} weeks`}</summary>
                        <ol>
                          {wks.map((w) => (
                            <li key={w.d} data-now={today >= w.d && today < addDays(w.d, 7) ? "" : undefined}>
                              <div className="rm-wk-top"><b>Week {w.n}</b><span className="muted num">{fmtDay(w.d)}</span>{w.x!.targetKg != null && <span className="num rm-wk-kg">{kg(w.x!.targetKg)}</span>}</div>
                              {w.x!.points.length > 0 && <div className="rm-wk-p">{w.x!.points.join(" · ")}</div>}
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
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
