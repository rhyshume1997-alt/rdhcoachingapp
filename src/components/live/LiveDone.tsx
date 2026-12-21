"use client";

import { BackLink } from "@/components/ui/BackLink";
import Link from "next/link";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ClientShell } from "@/components/client/ClientShell";
import { FinishHead, FirstSession, WeekDone, useFinishPlay } from "@/components/client/FinishMarks";
import { finishMarks } from "@/domain/engagement/session-marks";
import { HighlightList } from "@/components/client/Highlights";
import { AnimatedNumber, DrawnCheck } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { openOfflineDB, type OfflineSession } from "@/lib/offline/db";
import { finishSummary } from "@/domain/engagement/finish";
import { recordEvents, recordText, type DatedSet } from "@/domain/engagement/motivation";
import { levelName, sessionGame, type HabitDay } from "@/domain/engagement/game";
import { BadgeCard, CountUp, LevelBar, useSeenBadges } from "@/components/client/game/Game";
import { game as beats } from "@/lib/motion/tokens";
import { performedId } from "@/domain/training/types";
import type { FinishContext } from "@/server/live/motivation";
import { nextTargets, thenVsNowToday } from "@/domain/engagement/hooks";
import { biggestMoment, momentFromHighlight, type CelebrationMoment } from "@/domain/engagement/celebrations";
import { NextTime, SharePr, ThenNowList } from "@/components/client/hooks/Hooks";
import { LiftFactLine } from "@/components/client/LiftFact";
import { factSlot, pickFact, pickPrFact } from "@/domain/engagement/lift-facts";
import { useLiftFactsOn } from "@/lib/facts/pref";
import "@/components/client/complete.css";

/**
 * After a session: what was logged, and the true things it showed. Records and highlights are worked
 * out from the sets on this phone against the history before today, so they're right offline too.
 */
export function LiveDone({ ownerKey, ctx, game, owner }: { ownerKey: string; ctx: FinishContext; game: { checkins: string[]; habits: HabitDay[] }; owner: string }) {
  const { celebrate, reduced } = useFeedback();
  const [s, setS] = useState<OfflineSession | null | undefined>(undefined);
  const [skip, setSkip] = useState(false);
  // the game beats: 0 nothing yet, 1 points, 2 the bar fills, 3 badges, 4 level up. A tap skips to 4.
  const [beat, setBeat] = useState(0);
  const { mark } = useSeenBadges(owner);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("s");
    if (!id) { setS(null); return; }
    openOfflineDB(ownerKey).sessions.get(id).then((x) => setS(x ?? null));
  }, [ownerKey]);

  const f = useMemo(() => (s ? finishSummary({ ...ctx, sets: s.sets, shortMinutes: s.plan?.minutes ?? null }) : null), [s, ctx]);
  // points, level and badges: everything before this session, plus this session
  const g = useMemo(() => {
    if (!s || !f) return null;
    const sets: DatedSet[] = s.sets.filter((x) => x.completedAt && x.type !== "warmup").map((x) => ({ ...x, exerciseId: performedId(x), date: ctx.today }));
    return sessionGame(
      { today: ctx.today, startedOn: ctx.startedOn, planned: ctx.planned, trainedDays: ctx.trainedDays, checkins: game.checkins, habits: game.habits, records: recordEvents(ctx.history, ctx.refs), sets: ctx.history, refs: ctx.refs, goals: ctx.goals },
      { sets, records: f.records.map((r) => ({ ...r, date: ctx.today })) },
    );
  }, [s, f, ctx, game]);

  // what to aim for next time (Rhys's rep range on the set), and today against 8–16 weeks ago
  const hk = useMemo(() => {
    if (!s) return null;
    const today: DatedSet[] = s.sets.filter((x) => x.completedAt && x.type !== "warmup").map((x) => ({ ...x, exerciseId: performedId(x), date: ctx.today }));
    return { next: nextTargets(s.sets, ctx.refs), thenNow: thenVsNowToday(ctx.history, today, ctx.refs, ctx.today) };
  }, [s, ctx]);

  // plays once per session, in beats, after arriving from Finish. Reloading shows where it ended.
  useEffect(() => {
    if (!s || !g) return;
    const key = `rdh:game:${s.id}`;
    if (reduced || sessionStorage.getItem(key)) { setBeat(4); return; }
    sessionStorage.setItem(key, "1");
    const ts = ([[1, beats.beats.points], [2, beats.beats.fill], [3, beats.beats.badge], [4, beats.beats.levelUp]] as const)
      .map(([b, at]) => setTimeout(() => setBeat((cur) => Math.max(cur, b)), at * 1000));
    return () => ts.forEach(clearTimeout);
  }, [s, g, reduced]);
  const skipAll = () => { setSkip(true); setBeat(4); };
  // one celebration per finish: only the biggest of a level-up, a new badge or a goal/milestone plays.
  // A PR already had its own the moment its set was logged.
  const finale = useMemo<CelebrationMoment | null>(() => {
    const ms: CelebrationMoment[] = [];
    if (g?.levelUp) ms.push("levelUp");
    if (g && g.unlocked.length > 0) ms.push("badge");
    const hm = f?.moment ? momentFromHighlight(f.moment.kind) : null;
    if (hm) ms.push(hm);
    return biggestMoment(ms);
  }, [g, f]);
  // the level-up moment lands when the bar reaches the end, unless the client has tapped through
  const onLevelUp = useCallback((n: number) => {
    if (!skip && finale === "levelUp") celebrate({ level: 4, moment: "levelUp", eyebrow: "Level up", title: `Level ${n}`, detail: levelName(n), haptic: false });
  }, [skip, celebrate, finale]);

  // a new badge gets its celebration as the badges land, unless something bigger is coming
  useEffect(() => {
    if (!s || !g || beat < 3 || skip || finale !== "badge") return;
    const key = `rdh:badge:${s.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    celebrate({ level: 4, moment: "badge", eyebrow: "New badge", title: g.unlocked[0]!.title, quiet: true, haptic: false });
  }, [s, g, beat, skip, finale, celebrate]);

  // Session complete, Session 01 and Week done: planned sessions only, from the days before this one
  const marks = useMemo(() => finishMarks({ trainedDays: ctx.trainedDays, planned: ctx.planned, startedOn: ctx.startedOn, today: ctx.today }), [ctx]);
  const playMarks = useFinishPlay(s ? s.id : null);
  const [factsOn] = useLiftFactsOn();
  const endFact = useMemo(() => (s ? pickFact({ seed: s.id, slot: "end" }) : null), [s]);
  // a PB gets a fact about strength itself, for the exercise it was on (never the same one as the end fact)
  const prFact = useMemo(() => {
    const top = f?.records[0];
    const ref = top ? ctx.refs[top.exerciseId] : undefined;
    return s && ref ? pickPrFact({ seed: `${s.id}#pr`, slot: factSlot(ref), shown: endFact ? [endFact.id] : [] }) : null;
  }, [s, f, ctx.refs, endFact]);

  const minutes = s ? Math.max(1, Math.round((new Date(s.finishedAt ?? Date.now()).getTime() - new Date(s.startedAt).getTime()) / 60000)) : 0;

  // a target hit, a goal step or a milestone session gets confetti once, after the numbers land.
  // No haptic: it isn't inside a tap (Finish already gave one).
  useEffect(() => {
    if (!s || !f?.moment) return;
    const hm = momentFromHighlight(f.moment.kind);
    if (!hm || finale !== hm) return;
    const key = `rdh:moment:${s.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    const m = f.moment;
    const t = setTimeout(() => celebrate({ level: 4, moment: hm, eyebrow: m.kind === "milestone" ? "Milestone" : "Goal", title: m.title, detail: m.detail, quiet: true, haptic: false }), reduced ? 200 : 1600);
    return () => clearTimeout(t);
  }, [s, f, finale, celebrate, reduced]);

  if (s === undefined) return <ClientShell active="train" hideTabs live><div style={{ height: "100dvh" }} /></ClientShell>;
  const d = (x: number) => (skip || reduced ? 0 : x);
  const done = s?.sets.filter((x) => x.completedAt && x.type !== "warmup") ?? [];
  const byEx = new Map<string, typeof done>();
  for (const x of done) byEx.set(performedId(x), [...(byEx.get(performedId(x)) ?? []), x]);

  return (
    <ClientShell active="train" hideTabs live>
      <div className="cp" onPointerDown={skipAll}>
        <BackLink href="/app/train" label="Train" />
        <FinishHead marks={marks} play={playMarks} />
        <motion.div className="label accent" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: d(0.05) }}>Session logged, {s?.title ?? "Done"}</motion.div>
        <motion.h1 className="cp-stamp" initial={reduced ? { opacity: 0 } : { scale: 1.35, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...spring.reward, delay: d(0.1) }}>Done.</motion.h1>
        <motion.div className="cp-underline" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.5, delay: d(0.35), ease: [0.22, 1, 0.36, 1] }} />
        <FirstSession marks={marks} play={playMarks} />

        {f ? (
          <>
            <motion.div className="cp-facts" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.snap, delay: d(0.5) }}>
              <div><div className="v num"><AnimatedNumber value={minutes} delay={d(0.55)} durationS={d(0.8) || 0.01} /></div><div className="k">{minutes === 1 ? "minute" : "minutes"}</div></div>
              <div><div className="v num"><AnimatedNumber value={f.workingSets} delay={d(0.6)} durationS={d(0.8) || 0.01} /></div><div className="k">{f.workingSets === 1 ? "working set" : "working sets"}</div></div>
              <div><div className="v num"><AnimatedNumber value={f.exercises} delay={d(0.65)} durationS={d(0.8) || 0.01} /></div><div className="k">{f.exercises === 1 ? "exercise" : "exercises"}</div></div>
            </motion.div>

            {f.records.length > 0 && (
              <motion.section className="cp-prs" aria-label="Personal records" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.snap, delay: d(0.95) }}>
                <div className="cp-prs-h"><span className="chip solid">PR ×{f.records.length}</span><span className="label" style={{ color: "var(--paper-accent)" }}>Personal records</span></div>
                <p className="pr-message"><strong>Well done on {f.records[0]!.name}.</strong> {f.records.length>1?"More than one personal best today. Brilliant work.":"That’s a new personal best. Be proud of that one."}<small>Rhys, Automatic PR message</small></p>
                {f.records.map((p) => (
                  <div key={p.exerciseId} className="cp-pr"><div className="n">{p.name}</div><div className="dt">{recordText(p.record)}</div><SharePr exercise={p.name} loadKg={p.record.loadKg} reps={p.record.reps} date={ctx.today} liftingLab /></div>
                ))}
                {factsOn && prFact && <LiftFactLine fact={prFact} variant="inpaper" pr />}
              </motion.section>
            )}

            <WeekDone marks={marks} play={playMarks} />

            {hk && <ThenNowList items={hk.thenNow} />}

            {g && (
              <section className="gm-gain" aria-label="Points">
                <div className="gm-gain-top">
                  <span className="gm-gain-n">{beat >= 1 ? <CountUp value={g.earned} from={0} prefix="+" /> : "+0"}</span>
                  <span className="gm-gain-k">{g.earned === 1 ? "point" : "points"}</span>
                </div>
                <LevelBar points={beat >= 2 ? g.after.points : g.before.points} href="/app/badges" onLevelUp={onLevelUp} />
                <p className="gm-gain-note">
                  {g.earned > 0 ? `A planned session done: +${g.earned}.` : g.beyondPlan ? "This week's planned sessions were already done, so this one doesn't add points. Rest is part of the plan too." : "Today's session is already counted."}
                </p>
                {beat >= 3 && g.unlocked.length > 0 && (
                  <motion.div className="gm-unlocked" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={beats.pop}>
                    <div className="label accent">{g.unlocked.length === 1 ? "New badge" : `${g.unlocked.length} new badges`}, tap to see it</div>
                    <ul className="gm-badges" style={{ marginTop: 10 }}>
                      {g.unlocked.map((b) => <BadgeCard key={b.id} b={b} isNew onSeen={mark} />)}
                    </ul>
                  </motion.div>
                )}
                {beat >= 4 && g.levelUp && (
                  <motion.div className="gm-levelup" initial={reduced || skip ? false : { scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={beats.pop}>
                    <span className="d">Level {g.after.level}</span>
                    <span className="s">{g.after.name}. Level up.</span>
                  </motion.div>
                )}
              </section>
            )}

            <HighlightList items={f.highlights} at={(x) => d(1.2 + x)} />

            {byEx.size > 0 && (
              <motion.table className="lv-tab" style={{ marginTop: 24 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: d(1.8) }}>
                <thead><tr><th>Exercise</th><th className="r">Sets</th></tr></thead>
                <tbody>
                  {[...byEx.entries()].map(([id, sets]) => (
                    <tr key={id}><td>{ctx.refs[id]?.name ?? "Exercise"}</td><td className="r num">{sets.map((x) => `${x.loadKg ?? 0}×${x.reps ?? 0}`).join(", ")}</td></tr>
                  ))}
                </tbody>
              </motion.table>
            )}
            {hk && <NextTime targets={hk.next} />}
            {factsOn && endFact && <LiftFactLine fact={endFact} variant="paper" />}
            <p className="t-xs dim" style={{ marginTop: 14 }}>Rhys can see it once it&apos;s sent. If you&apos;re offline it goes when you&apos;re back.</p>
          </>
        ) : (
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 24 }}><DrawnCheck done size={24} stroke={3} /><p style={{ margin: 0 }}>It&apos;s logged. Rhys can see it once it&apos;s sent.</p></div>
        )}

        <Link href="/app" className="btn btn-accent btn-lg btn-block" style={{ textDecoration: "none", marginTop: 22 }}>Back to today</Link>
      </div>
    </ClientShell>
  );
}
