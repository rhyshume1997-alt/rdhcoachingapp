"use client";

import { BackLink } from "@/components/ui/BackLink";
import { useToast } from "@/components/feedback/Toast";
import { CloseX, useDismiss } from "@/components/ui/Dismiss";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { I } from "./icons";
import { ObjectIllustration } from "./illustrations";
import { FinishHead, FirstSession, WeekDone, useFinishPlay } from "./FinishMarks";
import { finishMarks } from "@/domain/engagement/session-marks";
import { addDays } from "@/domain/engagement/motivation";
import { renderShareCard, type ShareCardData } from "./share-card";
import "./complete.css";
import { AnimatedNumber, Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { openOfflineDB } from "@/lib/offline/db";
import { sessionVolume } from "@/domain/training/volume";
import { applyToBests, bestsFromHistory, detectRecords, headlineRecord, fmtKg, type PersonalRecord } from "@/domain/training/records";
import { comparisonSentence, pickComparison } from "@/domain/training/comparisons";
import { performedId, type LoggedSet } from "@/domain/training/types";
import { LIBRARY } from "@/prototype/library";
import * as F from "@/prototype/fixtures";
import { DEMO_OWNER, demoFinishedSets } from "@/prototype/demo";
import { sessionHighlights, type Highlight } from "@/domain/engagement/highlights";
import { HighlightList } from "./Highlights";
import { LiftFactLine } from "./LiftFact";
import { factSlot, pickFact, pickPrFact } from "@/domain/engagement/lift-facts";
import { useLiftFactsOn } from "@/lib/facts/pref";
import { position } from "@/domain/coaching/roadmap";
import { GOALS, LIFT_HISTORY } from "@/prototype/from-rhys";
import { useRoadmaps } from "@/prototype/plans-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";

interface Loaded { sets: LoggedSet[]; durationMin: number; demo: boolean; shortMinutes: number | null }

export function WorkoutComplete({ sessionId }: { sessionId?: string }) {
  const { emit, celebrate, reduced } = useFeedback();
  const [data, setData] = useState<Loaded | null>(null);
  const [skip, setSkip] = useState(false);
  const [share, setShare] = useState(false);
  const [roadmaps] = useRoadmaps();
  // the demo week (fixtures): the days already trained this week, plus a session the week before
  // (the demo client has done plenty), so Upper 3 is the one that makes the week
  const marks = useMemo(() => {
    const monday = addDays(F.TODAY, -5);
    const days = F.week.map((w, i) => ({ ...w, iso: addDays(monday, i) }));
    return finishMarks({ trainedDays: [addDays(monday, -3), ...days.filter((w) => w.state === "done").map((w) => w.iso)], planned: days.filter((w) => w.label !== "Rest").length, startedOn: null, today: F.TODAY });
  }, []);
  const playMarks = useFinishPlay(sessionId ?? "demo");
  const [factsOn] = useLiftFactsOn();
  const endFact = useMemo(() => pickFact({ seed: sessionId ?? "demo", slot: "end" }), [sessionId]);

  useEffect(() => {
    (async () => {
      if (sessionId) {
        const s = await openOfflineDB(DEMO_OWNER).sessions.get(sessionId);
        if (s && s.sets.some((x) => x.completedAt)) {
          const mins = Math.max(1, Math.round((new Date(s.finishedAt ?? Date.now()).getTime() - new Date(s.startedAt).getTime()) / 60000));
          setData({ sets: s.sets, durationMin: mins, demo: false, shortMinutes: s.plan?.minutes ?? null });
          return;
        }
      }
      setData({ sets: demoFinishedSets(), durationMin: 58, demo: true, shortMinutes: null });
    })();
  }, [sessionId]);

  const stats = useMemo(() => {
    if (!data) return null;
    const done = data.sets.filter((s) => s.completedAt);
    const working = done.filter((s) => s.type !== "warmup");
    // swapped sets count as the exercise actually done (its own loading, history and records)
    const asDone = done.map((s) => ({ ...s, exerciseId: performedId(s) }));
    const vol = sessionVolume(asDone, LIBRARY, { bodyweightKg: F.client.bodyweightKg });
    const prs: { rec: PersonalRecord; name: string }[] = [];
    for (const id of new Set(asDone.map((s) => s.exerciseId))) {
      const ref = LIBRARY[id];
      if (!ref) continue;
      let bests = bestsFromHistory(F.historyWithSwaps, ref);
      for (const s of asDone.filter((x) => x.exerciseId === id)) {
        const r = headlineRecord(detectRecords(s, ref, bests));
        if (r) prs.push({ rec: r, name: ref.name });
        bests = applyToBests(bests, s, ref);
      }
    }
    // keep the best record per exercise
    const byEx = new Map<string, { rec: PersonalRecord; name: string }>();
    for (const p of prs) byEx.set(p.rec.exerciseId, p);
    const exercisesDone = new Set(working.map((s) => s.exerciseId)).size;
    const comp = pickComparison(vol.totalKg, F.client.sessionsCompleted);
    const delta = vol.totalKg > 0 ? Math.round(((vol.totalKg - F.lastSessionVolumeKg) / F.lastSessionVolumeKg) * 100) : 0;
    const highlights = buildHighlights(data, [...byEx.keys()], roadmaps[DEMO_CLIENT_ID]);
    return { working: working.length, exercisesDone, vol, prs: [...byEx.values()], comp, delta, highlights };
  }, [data, roadmaps]);

  // a PB gets a fact about strength itself, for the exercise it was on (never the same one as the end fact)
  const prFact = useMemo(() => {
    const top = stats?.prs[0];
    const ref = top ? LIBRARY[top.rec.exerciseId] : undefined;
    return ref ? pickPrFact({ seed: `${sessionId ?? "demo"}#pr`, slot: factSlot(ref), shown: endFact ? [endFact.id] : [] }) : null;
  }, [stats, sessionId, endFact]);
  // sequence: level 3 on arrival, level 4 for records once the numbers have landed
  useEffect(() => {
    if (!stats) return;
    emit("success");
    if (stats.prs.length === 0) return;
    const t = setTimeout(() => {
      const top = stats.prs[0]!;
      celebrate({ level: 4, moment: "pr", eyebrow: "Personal record", title: top.name, detail: prDetail(top.rec), quiet: true });
    }, reduced || skip ? 200 : 2100);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats]);

  if (!data || !stats) return <ClientShell active="train" hideTabs><div style={{ height: "100dvh" }} /></ClientShell>;
  const d = (s: number) => (skip || reduced ? 0 : s); // tap anywhere skips the choreography

  const shareData: ShareCardData = {
    title: F.workout.title, date: "SAT 5 DEC 2026", durationMin: data.durationMin, workingSets: stats.working, volumeKg: stats.vol.totalKg,
    comparison: stats.comp ? comparisonSentence(stats.comp) : undefined,
    prs: stats.prs.map((p) => ({ exercise: p.name, detail: prDetail(p.rec) })), firstName: F.client.firstName,
    lines: F.workout.exercises.map((e) => {
      const best = data.sets.filter((s) => s.exerciseId === e.ref.id && s.completedAt && s.type !== "warmup").sort((a, b) => (b.loadKg ?? 0) - (a.loadKg ?? 0))[0];
      const ref = (best && LIBRARY[performedId(best)]) || e.ref;
      return { name: ref.name, best: best ? (ref.loading === "bodyweight" ? `BW × ${best.reps}` : `${fmtKg(best.loadKg ?? 0)} × ${best.reps}`) : "N/A" };
    }),
  };

  return (
    <ClientShell active="train" hideTabs>
      <ProtoBar items={[{ href: "/client?state=done", label: "← Today (done state)" }, { href: "/client/workout", label: "Active workout" }, { href: "/coach", label: "Coach workspace →" }]} />
      <div className="cp" onPointerDown={() => setSkip(true)}>
        <BackLink href="/client?state=done" label="Today" />
        {data.demo && <div className="cp-demo">Showing a demo session</div>}
        <FinishHead marks={marks} play={playMarks} />
        <motion.div className="label accent" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: d(0.05) }}>Session logged · {F.workout.title}</motion.div>
        <motion.h1 className="cp-stamp" initial={reduced ? { opacity: 0 } : { scale: 1.35, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...spring.reward, delay: d(0.1) }}>
          Done.
        </motion.h1>
        <motion.div className="cp-underline" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.5, delay: d(0.35), ease: [0.22, 1, 0.36, 1] }} />
        <FirstSession marks={marks} play={playMarks} />

        <motion.div className="cp-facts" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.snap, delay: d(0.5) }}>
          <div><div className="v"><AnimatedNumber value={data.durationMin} delay={d(0.55)} durationS={d(0.8) || 0.01} /></div><div className="k">minutes</div></div>
          <div><div className="v"><AnimatedNumber value={stats.working} delay={d(0.6)} durationS={d(0.8) || 0.01} /></div><div className="k">working sets</div></div>
          <div><div className="v"><AnimatedNumber value={stats.exercisesDone} delay={d(0.65)} durationS={d(0.8) || 0.01} /></div><div className="k">exercises</div></div>
        </motion.div>

        <motion.section className="cp-vol" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.snap, delay: d(0.95) }}>
          <div className="label">Total volume</div>
          <div className="cp-big num"><AnimatedNumber value={stats.vol.totalKg} delay={d(1.0)} durationS={d(1.3) || 0.01} /><span>kg</span></div>
          {stats.comp ? (
            <div className="cp-comp">
              <motion.div initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ ...spring.snap, delay: d(1.9) }}>
                <ObjectIllustration id={stats.comp.object.id} width={150} />
              </motion.div>
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: d(2.0) }}>
                <div className="cp-comp-t">{comparisonSentence(stats.comp)}</div>
                <div className="cp-comp-s">Every working set, weight times reps, added up.</div>
              </motion.div>
            </div>
          ) : (
            <div className="cp-comp-s">Not enough loaded sets to compare to anything yet.</div>
          )}
          {(stats.vol.hasFloorValues || stats.vol.uncountedWorkingSets > 0) && (
            <div className="cp-caveat">
              {stats.vol.hasFloorValues && "T-bar row counts the plates only (the machine's own weight is unknown), so your real total is a bit higher. "}
              {stats.vol.uncountedWorkingSets > 0 && `${stats.vol.uncountedWorkingSets} bodyweight sets aren't included because there's no recent weigh-in.`}
            </div>
          )}
        </motion.section>

        {stats.prs.length > 0 && (
          <motion.section className="cp-prs" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.snap, delay: d(2.3) }}>
            <div className="cp-prs-h"><span className="chip solid">PR ×{stats.prs.length}</span><span className="label" style={{ color: "var(--paper-accent)" }}>Personal records</span></div>
            {stats.prs.map((p, i) => (
              <motion.div key={p.rec.setId} className="cp-pr" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ ...spring.snap, delay: d(2.45 + i * 0.12) }}>
                <div className="n">{p.name}</div>
                <div className="dt">{prDetail(p.rec)}</div>
              </motion.div>
            ))}
            {factsOn && prFact && <LiftFactLine fact={prFact} variant="inpaper" pr />}
          </motion.section>
        )}

        <HighlightList items={stats.highlights} at={(x) => d(2.7 + x)} />

        <WeekDone marks={marks} play={playMarks} />

        <motion.section className="cp-rows" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: d(3.3) }}>
          <div className="cp-row">
            <div className="delta num">{stats.delta >= 0 ? "+" : ""}{stats.delta}%</div>
            <div><div className="t">Volume vs last Upper 3</div><div className="s">{F.lastSessionVolumeKg.toLocaleString("en-GB")}kg last Saturday. More isn't the goal, quality reps are. Shown for reference.</div></div>
          </div>
        </motion.section>

        {factsOn && endFact && <LiftFactLine fact={endFact} variant="paper" />}

        <label className="cp-note">
          <span className="label">Note for Rhys (optional)</span>
          <textarea rows={2} placeholder="How did it feel? Anything niggling?" />
        </label>

        <div className="cp-actions">
          <Pressable className="btn btn-line btn-lg" onClick={() => setShare(true)}><I.share /> Share</Pressable>
          <Link href="/client?state=done" className="btn btn-accent btn-lg" style={{ textDecoration: "none", flex: 1 }} onClick={() => emit("confirm")}>Done</Link>
        </div>
      </div>
      <AnimatePresence>{share && <ShareSheet data={shareData} onClose={() => setShare(false)} />}</AnimatePresence>
    </ClientShell>
  );
}



/** Today's sets, grouped by the exercise actually done, against last time, Rhys's targets and the phase. */
function buildHighlights(data: Loaded, prIds: string[], roadmap: Parameters<typeof position>[0] | undefined): Highlight[] {
  const ids = [...new Set(data.sets.map((s) => performedId(s)))];
  const exercises = ids.map((id) => {
    const mine = data.sets.filter((s) => performedId(s) === id).map((s) => ({ ...s, exerciseId: id }));
    const hist = F.historyWithSwaps.filter((s) => s.exerciseId === id && s.type !== "warmup" && s.completedAt);
    const lastDay = hist.map((s) => s.completedAt!.slice(0, 10)).sort().at(-1);
    const last = lastDay ? hist.filter((s) => s.completedAt!.startsWith(lastDay)).sort((a, b) => a.setIndex - b.setIndex).map((s) => ({ loadKg: s.loadKg ?? 0, reps: s.reps ?? 0 })) : null;
    const ref = LIBRARY[id];
    return {
      id, name: ref?.name ?? id, sets: mine, last,
      plannedWorking: mine.filter((s) => s.type !== "warmup").length,
      repsOnly: ref?.loading === "bodyweight" || ref?.loading === "assisted",
    };
  });
  const pos = roadmap ? position(roadmap, F.TODAY) : null;
  const phase = pos?.state === "in" && pos.phase ? { title: pos.phase.title, startsOn: pos.phase.startsOn, weeks: pos.phase.weeks } : null;
  const planned = F.week.filter((d) => d.label !== "Rest").length;
  const done = F.week.filter((d) => d.state === "done" || d.state === "today").length;
  return sessionHighlights({
    today: F.TODAY, exercises, lifts: LIFT_HISTORY, goals: GOALS, phase, prExerciseIds: prIds,
    shortOnTime: data.shortMinutes ? { minutes: data.shortMinutes } : null, week: { planned, done },
  });
}

function prDetail(r: PersonalRecord) {
  if (r.kind === "heaviest") return `${fmtKg(r.loadKg)} × ${r.reps} · heaviest ever (was ${fmtKg(r.previous ?? 0)})`;
  if (r.kind === "e1rm") return `${fmtKg(r.loadKg)} × ${r.reps} · strongest set yet`;
  return r.loadKg > 0 ? `${r.reps} reps at ${fmtKg(r.loadKg)} (was ${r.previous})` : `${r.reps} reps (was ${r.previous})`;
}

function ShareSheet({ data, onClose }: { data: ShareCardData; onClose: () => void }) {
  const { emit } = useFeedback();
  const [inc, setInc] = useState({ volume: true, prs: true, lines: true, duration: true });
  const [busy, setBusy] = useState(false);
  const filtered: ShareCardData = {
    title: data.title, date: data.date, firstName: data.firstName,
    durationMin: inc.duration ? data.durationMin : undefined, workingSets: inc.duration ? data.workingSets : undefined,
    volumeKg: inc.volume ? data.volumeKg : undefined, comparison: inc.volume ? data.comparison : undefined,
    prs: inc.prs ? data.prs : undefined, lines: inc.lines ? data.lines : undefined,
  };
  useDismiss(true, onClose);
  const toast = useToast();
  const save = async () => {
    setBusy(true);
    emit("confirm");
    try {
      const blob = await renderShareCard(filtered);
      const file = new File([blob], "rdh-session.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => undefined);
      else { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); }
    } catch {
      toast({ title: "Couldn't make the image", body: "Try again in a moment.", tone: "problem" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} style={{ position: "fixed", inset: 0, background: "var(--scrim)", zIndex: 60 }} />
      <motion.div className="share-sheet" role="dialog" aria-modal="true" aria-label="Share session" initial={{ y: "100%", x: "-50%" }} animate={{ y: 0, x: "-50%" }} exit={{ y: "100%", x: "-50%" }} transition={spring.snap}>
        <div className="grab" />
        <CloseX onClose={onClose} />
        <div className="share-prev">
          <div className="rc">
            <div className="rc-k">RDH Coaching · Training receipt</div>
            <div className="rc-t">{data.title}</div>
            <div className="rc-d">{data.date}</div>
            <div className="rc-dash" />
            {filtered.durationMin != null && <div className="rc-r"><span>Duration</span><b>{filtered.durationMin} MIN</b></div>}
            {filtered.volumeKg != null && <div className="rc-r"><span>Volume</span><b>{filtered.volumeKg.toLocaleString("en-GB")} KG</b></div>}
            {filtered.prs && <div className="rc-pr">PR ×{filtered.prs.length}</div>}
          </div>
        </div>
        <div className="share-opts">
          <div className="label" style={{ marginBottom: 8 }}>Include</div>
          {([["duration", "Duration & sets"], ["volume", "Volume & comparison"], ["prs", "Personal records"], ["lines", "Best set per exercise"]] as const).map(([k, l]) => (
            <label key={k} className="opt"><span>{l}</span><input type="checkbox" checked={inc[k]} onChange={(e) => { emit("selection"); setInc({ ...inc, [k]: e.target.checked }); }} /></label>
          ))}
          <div className="t-xs dim" style={{ marginTop: 8 }}>Your weight, photos and food never go on these.</div>
        </div>
        <Pressable className="btn btn-accent btn-lg btn-block" onClick={save} disabled={busy}>{busy ? "Making image…" : "Save story image"}</Pressable>
      </motion.div>
    </>
  );
}
