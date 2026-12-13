"use client";

import Link from "next/link";
import { useState } from "react";
import { summariseSets } from "@/domain/training/set-summary";
import type { TrainWorkoutPlan } from "@/server/live/client";
import "./train-tabs.css";

interface W { id: string; title: string; subtitle: string | null; exercises: number }

/** Train: the programme's workouts as tabs along the top. Tap one to see what's in it, then start it. */
export function TrainTabs({ workouts, plans, nextId, activeId }: { workouts: W[]; plans: TrainWorkoutPlan[]; nextId: string | null; activeId: string | null }) {
  const first = Math.max(0, workouts.findIndex((w) => w.id === (activeId ?? nextId)));
  const [tab, setTab] = useState(first);
  const w = workouts[tab] ?? workouts[0]!;
  const items = plans.find((p) => p.id === w.id)?.items ?? [];
  const going = w.id === activeId;
  const tag = going ? "In progress" : w.id === nextId && !activeId ? "Next up" : null;
  return (
    <>
      <div className="wk-tabs" role="tablist" aria-label="Your workouts">
        {workouts.map((x, i) => (
          <button key={x.id} type="button" role="tab" data-day={(i % 5) + 1} aria-selected={i === tab} aria-controls="tt-panel" onClick={() => setTab(i)}>
            <span className="wk-tab-n" aria-hidden>{i + 1}</span><span className="wk-tab-t">{x.title}</span>
          </button>
        ))}
      </div>
      <div id="tt-panel" role="tabpanel" className="tt-panel" data-day={(tab % 5) + 1} aria-label={w.title}>
        <div className="tt-head">
          {tag && <span className="tt-tag">{tag}</span>}
          <h2 className="tt-title">{w.title}</h2>
          <p className="tt-sub">{[w.subtitle, `${items.length || w.exercises} ${(items.length || w.exercises) === 1 ? "exercise" : "exercises"}`].filter(Boolean).join(" · ")}</p>
        </div>
        {items.length > 0 && (
          <ol className="tt-list" aria-label={`In ${w.title}`}>
            {items.map((e, i) => {
              const sum = summariseSets(e.sets);
              return (
                <li key={i}>
                  <span className="tt-n" aria-hidden>{i + 1}</span>
                  <span className="tt-ex">
                    <span className="tt-exn">{e.name}{e.supersetGroup && <span className="tt-ss">Superset {e.supersetGroup}</span>}</span>
                    <span className="tt-sets">{sum.kinds.map((k) => <span key={k.type} className="set-chip" data-set={k.type}>{k.text}</span>)}</span>
                    {(sum.reps || sum.rest) && <span className="tt-meta">{[sum.reps, sum.rest].filter(Boolean).join(" · ")}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        <Link className="btn btn-accent btn-lg btn-block tt-go" href={`/app/workout/${w.id}`}>{going ? `Carry on with ${w.title}` : `Start ${w.title}`}</Link>
      </div>
    </>
  );
}
