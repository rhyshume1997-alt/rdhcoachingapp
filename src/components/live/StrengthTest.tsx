"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { logResultAction, saveLiftsAction, setMyPrefsAction } from "@/server/actions/group";
import { COMMON_LIFTS, FORMULAS, MAX_LIFTS, MAX_TEST_REPS, explainE1rm, improvementPct, liftsProblem, resultProblem } from "@/domain/coaching/strength-test";
import type { MyTest, Lift } from "@/server/live/group-strength";

const SAY: Record<MyTest["window"], string> = {
  before: "The strength test opens when week 1 starts. You'll pick 2 or 3 lifts and test them.",
  week1: "Week 1: pick your 2 or 3 lifts, then do a heavy set of each. After this week your lifts lock, so the week 8 re-test measures the same ones.",
  between: "Your lifts are locked. The re-test is in week 8, same lifts, same way.",
  week8: "Week 8: re-test. Do your same lifts and put your heaviest set in.",
  over: "The test is finished. Here's where you started and where you got to.",
};

export function StrengthTest({ t }: { t: MyTest }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [busy, start] = useSafeTransition();
  const [picked, setPicked] = useState<string[]>(t.lifts.map((l) => l.name));
  const [custom, setCustom] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const canPick = t.window === "week1";
  const canLog = t.window === "week1" || t.window === "week8";
  const phase = t.window === "week8" ? "end" : "start";

  const toggle = (n: string) => { setMsg(null); setPicked((p) => (p.some((x) => x.toLowerCase() === n.toLowerCase()) ? p.filter((x) => x.toLowerCase() !== n.toLowerCase()) : p.length >= MAX_LIFTS ? p : [...p, n])); };
  const addCustom = () => { const n = custom.trim(); if (!n) return; if (picked.length >= MAX_LIFTS) { setMsg({ ok: false, text: `Up to ${MAX_LIFTS} lifts.` }); return; } if (!picked.some((x) => x.toLowerCase() === n.toLowerCase())) setPicked((p) => [...p, n]); setCustom(""); };
  const saveLifts = () => {
    const problem = liftsProblem(picked);
    if (problem) { emit("warning"); setMsg({ ok: false, text: problem }); return; }
    emit("confirm");
    start(async () => {
      const r = await saveLiftsAction(t.groupId, picked).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      setMsg(r.ok ? { ok: true, text: "Lifts saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  };
  const setPref = (p: { tracker?: "app" | "mfp"; named?: boolean }) => start(async () => { const r = await setMyPrefsAction(t.groupId, p); if (!r.ok) setMsg({ ok: false, text: r.error }); router.refresh(); });

  return (
    <>
      <section className="section"><p>{SAY[t.window]}</p></section>

      {(canPick || t.lifts.length === 0) && t.window !== "before" && t.window !== "over" && canPick && (
        <section className="section" aria-label="Pick your lifts">
          <h2 className="d-md">Your lifts</h2>
          <div className="st-chips">
            {COMMON_LIFTS.map((n) => {
              const on = picked.some((x) => x.toLowerCase() === n.toLowerCase());
              return <button key={n} type="button" className="st-chip" aria-pressed={on} onClick={() => toggle(n)}>{n}</button>;
            })}
          </div>
          <div className="st-add">
            <input value={custom} maxLength={40} placeholder="Or type your own" onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustom(); } }} />
            <button type="button" className="btn btn-line btn-sm" onClick={addCustom} disabled={!custom.trim()}>Add</button>
          </div>
          <p className="muted">Picked ({picked.length} of {MAX_LIFTS}): {picked.length ? picked.join(", ") : "none yet"}</p>
          <button type="button" className="btn btn-accent" onClick={saveLifts} disabled={busy || picked.length < 2}>{busy ? "Saving" : "Save my lifts"}</button>
          {msg && <p className={msg.ok ? "muted" : "gp-err"} role="alert">{msg.text}</p>}
        </section>
      )}

      {t.lifts.length > 0 && (
        <section className="section" aria-label="Your results">
          <h2 className="d-md">{canLog ? (phase === "end" ? "Re-test" : "First test") : "Your results"}</h2>
          {canLog && <p className="muted">Do a heavy set of 1 to {MAX_TEST_REPS} reps with good form. We work out your estimated one rep max with the {FORMULAS[t.formula].name} formula: {FORMULAS[t.formula].sum}.</p>}
          <ul className="st-list">
            {t.lifts.map((l) => <LiftRow key={l.id} lift={l} t={t} canLog={canLog} phase={phase} />)}
          </ul>
        </section>
      )}

      {t.board.length > 0 && (
        <section className="section" aria-label="Leaderboard">
          <h2 className="d-md">Who improved most</h2>
          <p className="muted">Ranked by percentage improvement on your lifts, not by who lifts the heaviest. Only people who've finished the re-test are in it.</p>
          <ol className="st-board">
            {t.board.map((r) => (
              <li key={r.who} data-me={r.isMe ? "" : undefined}><span>{r.rank}</span><span className="st-nm">{r.label}</span><span>{r.pct > 0 ? "+" : ""}{r.pct}%</span></li>
            ))}
          </ol>
        </section>
      )}

      <section className="section" aria-label="Your choices">
        <label className="st-opt"><input type="checkbox" checked={t.named} disabled={busy} onChange={(e) => setPref({ named: e.target.checked })} /> Show my first name on the leaderboard. Off means I show as Anonymous.</label>
      </section>
    </>
  );
}

function LiftRow({ lift, t, canLog, phase }: { lift: Lift; t: MyTest; canLog: boolean; phase: "start" | "end" }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [busy, start] = useSafeTransition();
  const cur = phase === "end" ? lift.end : lift.start;
  const [w, setW] = useState(cur ? String(cur.weightKg) : "");
  const [r, setR] = useState(cur ? String(cur.reps) : "");
  const [err, setErr] = useState<string | null>(null);
  const wn = Number(w), rn = Number(r);
  const live = w && r && !resultProblem(wn, rn) ? explainE1rm(wn, rn, t.formula) : null;
  const change = lift.start && lift.end ? improvementPct(lift.start.e1rm, lift.end.e1rm) : null;
  const save = () => {
    const problem = resultProblem(wn, rn);
    if (problem) { emit("warning"); setErr(problem); return; }
    emit("confirm");
    start(async () => {
      const x = await logResultAction(t.groupId, lift.id, wn, rn).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      if (!x.ok) { setErr(x.error); return; }
      setErr(null); router.refresh();
    });
  };
  return (
    <li className="st-lift">
      <h3 className="st-h">{lift.name}</h3>
      <div className="st-nums">
        <div><span className="label">Week 1</span><span>{lift.start ? `${lift.start.e1rm} kg` : "Not done"}</span></div>
        <div><span className="label">Week 8</span><span>{lift.end ? `${lift.end.e1rm} kg` : "Not done"}</span></div>
        <div><span className="label">Change</span><span>{change === null ? "–" : `${change > 0 ? "+" : ""}${change}%`}</span></div>
      </div>
      {cur && <p className="muted st-how">{explainE1rm(cur.weightKg, cur.reps, t.formula)}</p>}
      {canLog && (
        <div className="st-form">
          <label>Weight (kg)<input inputMode="decimal" value={w} onChange={(e) => { setW(e.target.value); setErr(null); }} /></label>
          <label>Reps<input inputMode="numeric" value={r} onChange={(e) => { setR(e.target.value); setErr(null); }} /></label>
          <button type="button" className="btn btn-accent btn-sm" onClick={save} disabled={busy || !w || !r}>{cur ? "Update" : "Save"}</button>
        </div>
      )}
      {canLog && live && <p className="muted st-how">{live}</p>}
      {err && <p className="gp-err" role="alert">{err}</p>}
    </li>
  );
}

/** Pick how you track, once. It stays. */
export function TrackerChoice({ groupId, tracker }: { groupId: string; tracker: "app" | "mfp" | null }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [busy, start] = useSafeTransition();
  const [err, setErr] = useState<string | null>(null);
  if (tracker) return <p className="muted">You track in {tracker === "app" ? "this app" : "MyFitnessPal"}. It stays that way for Shred 8.</p>;
  const pick = (t: "app" | "mfp") => { emit("confirm"); start(async () => { const r = await setMyPrefsAction(groupId, { tracker: t }); if (!r.ok) setErr(r.error); router.refresh(); }); };
  return (
    <div>
      <div className="label">How will you track?</div>
      <p className="muted">Pick one and stick with it for the 8 weeks.</p>
      <div className="st-add">
        <button type="button" className="btn btn-line" disabled={busy} onClick={() => pick("app")}>In this app</button>
        <button type="button" className="btn btn-line" disabled={busy} onClick={() => pick("mfp")}>MyFitnessPal</button>
      </div>
      {err && <p className="gp-err" role="alert">{err}</p>}
    </div>
  );
}
