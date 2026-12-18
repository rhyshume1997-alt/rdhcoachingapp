"use client";

import Link from "next/link";
import { Ascent } from "./Ascent";
import { useLayoutEffect, useRef, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { stageProgress, type JourneyData, type Recap } from "@/domain/engagement/journey";
import "./journey.css";

const ridge = "M2 42 Q36 41 53 32 T91 28 Q109 31 137 22 T177 18 Q194 22 228 13 T271 10 Q286 12 318 3";
const fmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const date = (iso: string) => fmt.format(new Date(iso));
function duration(days: number) {
  const weeks = Math.floor(days / 7), rest = days % 7;
  return [weeks && weeks + (weeks === 1 ? " week" : " weeks"), rest && rest + (rest === 1 ? " day" : " days")].filter(Boolean).join(", ");
}

function useFlick(move: (by: number) => void) {
  const origin = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(e: React.TouchEvent) {
      const t = e.touches[0];
      origin.current = t && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchCancel() { origin.current = null; },
    onTouchEnd(e: React.TouchEvent) {
      const t = e.changedTouches[0], s = origin.current;
      origin.current = null;
      if (!s || !t) return;
      const dx = t.clientX - s.x;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(t.clientY - s.y) * 1.4) move(dx < 0 ? 1 : -1);
    },
  };
}

export function Journey({ data, live = false }: { data: JourneyData; live?: boolean }) {
  const { today, stages, target, recaps } = data;
  const { emit } = useFeedback();
  const current = stages.findIndex(p => stageProgress(p, today).remaining > 0);
  const home = current < 0 ? stages.length - 1 : current;
  const [at, setAt] = useState<number | null>(null);
  const index = at !== null && stages[at] ? at : home;
  const phase = stages[index];
  const [open, setOpen] = useState(false);
  function move(by: number) {
    if (!stages[index + by]) return;
    emit("selection");
    setAt(index + by);
  }
  const flick = useFlick(move);
  const progress = phase && stageProgress(phase, today);
  const active = progress && progress.week > 0 && progress.remaining > 0;
  const lift = index === home && (active || !phase) ? target : undefined;
  const root = live ? "/app" : "/client";
  const latest = recaps[0];
  return (
    <section className="journey" aria-label="The Journey" data-tour={latest ? "journey" : undefined}>
      <Ascent />
      {progress && <div className="jy-track" role="progressbar" aria-label="Phase time elapsed" aria-valuenow={progress.percent}>
        <svg viewBox="0 0 320 46" preserveAspectRatio="none" aria-hidden="true">
          <path pathLength="100" d={ridge} />
          <path pathLength="100" d={ridge} strokeDasharray="100" strokeDashoffset={100 - progress.percent} />
        </svg>
      </div>}
      <div className="jy-head">
        <h2>The Journey</h2>
        <Link prefetch={false} href={root + "/roadmap"} aria-label="Current phase: see your roadmap">Roadmap</Link>
      </div>
      <div {...flick} className="jy-path" aria-live="polite">
        <div className="jy-frame" key={index}>
          <div className="jy-line">
            <strong>{phase?.title ?? "Your coaching plan"}</strong>
            {progress && phase && <span>{active ? `Week ${progress.week} of ${phase.weeks}` : progress.week ? "Finished" : "Coming up"}</span>}
          </div>
          {progress && phase && <>
            <div className="jy-time">{active ? `${progress.percent}% through · ${duration(progress.remaining)} left` : date(phase.startsOn)} · {date(progress.end)}</div>
          </>}
          {phase?.goal && <details className="jy-details">
            <summary>Phase goal</summary>
            {phase.goal && <p>{phase.goal}</p>}
          </details>}
          {lift && <Link className="jy-lift" href={root + "/progress"}>
            <span>{lift.label}<small>{lift.percent === 100 ? "Goal reached" : lift.estimate
              ? (lift.trend ? "At your pace" : "Estimate") + " · about " + lift.estimate + (lift.estimate === 1 ? " week" : " weeks") + " left"
              : "Your next step is to hit the target reps"}</small></span>
            <b aria-label={lift.percent + "% from your starting point"}>{lift.percent}%</b>
          </Link>}
          {!phase && !lift && <p>{data.start && data.start <= today ? "Coaching since " + date(data.start) : "Your plan will appear here when Rhys sets it."}</p>}
        </div>
      </div>
      <div className="jy-actions">
        {index !== home && <button onClick={() => setAt(null)}>Today</button>}
        {stages.length > 1 && <>
          <button onClick={() => move(-1)} disabled={index === 0}>Previous phase</button>
          <button onClick={() => move(1)} disabled={index === stages.length - 1}>Next phase</button>
        </>}
      </div>
      {latest ? <button className="jy-recap" onClick={() => { emit("selection"); setOpen(true); }} aria-haspopup="dialog">
        <span>{latest.title} Wrapped</span><strong>View recap</strong>
      </button> : data.next && <div className="jy-time">First recap available from {date(data.next)}</div>}
      {open && latest && <Archive recaps={recaps} next={data.next} close={() => setOpen(false)} />}
    </section>
  );
}

function Archive({ recaps, next, close }: { recaps: Recap[]; next?: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { emit } = useFeedback();
  const [kind, setKind] = useState("All");
  const [at, setAt] = useState(0);
  const list = kind === "All" ? recaps : recaps.filter(r => r.kind === kind);
  const item = list[at] ?? list[0] ?? recaps[0]!;
  const move = (by: number) => {
    if (!list[at + by]) return;
    emit("selection");
    setAt(at + by);
  };
  // The newest recap is first. Swipe right to go back in time.
  const flick = useFlick(by => move(-by));
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    const previous = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  const wins = [
    [item.training, "Training days on plan"],
    [item.habits, "Days you logged habits"],
    [item.checkins, "Check-ins sent"],
    [item.records, "Personal bests"],
  ] as const;
  const headline = item.highlight ? "A new best on " + item.highlight
    : item.training ? "You trained on " + item.training + (item.training === 1 ? " day" : " days")
    : item.habits ? "You logged habits on " + item.habits + (item.habits === 1 ? " day" : " days")
    : item.checkins === 1 ? "You checked in with Rhys" : "You sent " + item.checkins + " check-ins";
  return (
    <dialog className="jy-dialog" ref={ref} aria-label="Your Wrapped archive" onCancel={close}
      onKeyDown={e => {
        if (e.target instanceof HTMLSelectElement) return;
        if (e.key === "ArrowLeft") move(1);
        if (e.key === "ArrowRight") move(-1);
      }}>
      <div className="jy-head"><h2>Wrapped</h2><button onClick={close}>Close</button></div>
      <div className="jy-filters">
        <select aria-label="Recap type" value={kind} onChange={e => { setKind(e.target.value); setAt(0); }}>
          <option value="All">All recaps</option>
          {["Week", "Month", "Six months", "Year"].filter(k => recaps.some(r => r.kind === k)).map(k => <option key={k}>{k}</option>)}
        </select>
        <select aria-label="Recap period" value={at} onChange={e => setAt(Number(e.target.value))}>
          {list.map((r, i) => <option key={i} value={i}>{r.title}</option>)}
        </select>
      </div>
      <div {...flick} className="jy-story" aria-live="polite">
        <div key={item.kind + item.to} className="jy-frame">
          <div className="jy-time">{date(item.from)} – {date(item.to)}</div>
          <h3>{headline}{item.set && <span>{item.set}</span>}</h3>
          <dl>{wins.map(([count, label]) => count > 0 && <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
        </div>
      </div>
      <div className="jy-nav">
        <button disabled={at === list.length - 1} onClick={() => move(1)}>Earlier</button>
        <span>{list.length - at} of {list.length}</span>
        <button disabled={!at} onClick={() => move(-1)}>Later</button>
      </div>
      {next && <p className="jy-time">Next recap from {date(next)}</p>}
    </dialog>
  );
}
