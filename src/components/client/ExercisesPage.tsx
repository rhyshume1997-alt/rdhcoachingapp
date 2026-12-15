"use client";

import { ExerciseIcon, movementOf } from "@/components/brand/ExerciseIcon";
import { useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { DemoPlayer } from "./DemoPlayer";
import { I } from "./icons";
import "./extras.css";
import "./workout.css";
import "./from-rhys.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { MUSCLE_LABEL } from "@/domain/training/swaps";
import { estimateOneRepMax, fmtKg } from "@/domain/training/records";
import { LIBRARY_LIST } from "@/prototype/library";
import { LIFT_HISTORY } from "@/prototype/from-rhys";
import { useContent } from "@/prototype/content-store";
import { BackLink } from "@/components/ui/BackLink";

const GROUPS = [
  { id: "legs", label: "Legs" }, { id: "hinge", label: "Hinge" }, { id: "push", label: "Push" }, { id: "pull", label: "Pull" },
  { id: "delts", label: "Shoulders" }, { id: "arms", label: "Arms" }, { id: "core", label: "Core" },
] as const;

/** Every exercise in Rhys's library: how to do it, Rhys's demo if there is one, and your best set. */
export function ExercisesPage() {
  const [c] = useContent();
  const { emit } = useFeedback();
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = LIBRARY_LIST.filter((e) => (!group || e.pattern === group) && words.every((w) => `${e.name} ${e.equipment} ${e.primary.map((m) => MUSCLE_LABEL[m]).join(" ")}`.toLowerCase().includes(w)));
  const groups = GROUPS.filter((g) => LIBRARY_LIST.some((e) => e.pattern === g.id));

  return (
    <ClientShell active="train">
      <ProtoBar items={[{ href: "/client/more", label: "← More" }, { href: "/coach/content?tab=demos", label: "Rhys adds demos →" }]} />
      <BackLink href="/client/more" label="More" />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">Exercises</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>How to do each one</h1>
        <p className="t-s muted" style={{ margin: "6px 0 0" }}>Rhys&apos;s cues for every exercise, and a demo where Rhys has added one.</p>
      </section>
      <section className="section" aria-label="Find" style={{ paddingBottom: 16 }}>
        <label className="xx-f"><span>Search</span><input type="search" value={q} placeholder="Name, kit or muscle" onChange={(e) => setQ(e.target.value)} /></label>
        <div className="xx-chips" role="radiogroup" aria-label="Body part" style={{ marginTop: 12 }}>
          <button className="xx-chip" role="radio" aria-checked={group === null} onClick={() => { emit("selection"); setGroup(null); }}>All</button>
          {groups.map((g) => <button key={g.id} className="xx-chip" role="radio" aria-checked={group === g.id} onClick={() => { emit("selection"); setGroup(g.id); }}>{g.label}</button>)}
        </div>
      </section>
      <section className="section" aria-label="Exercises">
        {list.length === 0 ? <p className="fr-empty">Nothing matches that.</p> : (
          <ul className="xx-list">
            {list.map((e) => {
              const demo = c.demos[e.id] || e.demo?.url;
              const best = LIFT_HISTORY[e.id]?.points.slice().sort((a, b) => estimateOneRepMax(b.loadKg, b.reps) - estimateOneRepMax(a.loadKg, a.reps))[0];
              return (
                <li key={e.id} style={{ display: "block" }}>
                  <button className="lb-row" aria-expanded={open === e.id} onClick={() => { emit("selection"); setOpen(open === e.id ? null : e.id); }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>{movementOf(e.pattern) && <ExerciseIcon movement={movementOf(e.pattern)!} />}<span><span className="t">{e.name}</span><span className="s" style={{ display: "block" }}>{e.equipment} · {e.primary.map((m) => MUSCLE_LABEL[m]).join(", ")}{demo ? " · Demo" : ""}</span></span></span>
                    <I.chevron />
                  </button>
                  {open === e.id && (
                    <div className="lb-open">
                      <DemoPlayer url={demo} label={c.demos[e.id] ? undefined : e.demo?.label} name={e.name} />
                      <div className="label">Cues</div>
                      <ol className="ex-cues">{e.cues.map((cue) => <li key={cue}>{cue}</li>)}</ol>
                      {best && <p className="ex-best">Your best: <b className="num">{fmtKg(best.loadKg)} × {best.reps}</b></p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
