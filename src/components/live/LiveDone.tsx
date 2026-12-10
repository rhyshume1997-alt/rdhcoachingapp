"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { ClientShell } from "@/components/client/ClientShell";
import { HighlightList } from "@/components/client/Highlights";
import { AnimatedNumber, DrawnCheck } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { openOfflineDB, type OfflineSession } from "@/lib/offline/db";
import { finishSummary } from "@/domain/engagement/finish";
import { recordText } from "@/domain/engagement/motivation";
import { performedId } from "@/domain/training/types";
import type { FinishContext } from "@/server/live/motivation";
import "@/components/client/complete.css";

/**
 * After a session: what was logged, and the true things it showed. Records and highlights are worked
 * out from the sets on this phone against the history before today, so they're right offline too.
 */
export function LiveDone({ ownerKey, ctx }: { ownerKey: string; ctx: FinishContext }) {
  const { celebrate, reduced } = useFeedback();
  const [s, setS] = useState<OfflineSession | null | undefined>(undefined);
  const [skip, setSkip] = useState(false);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("s");
    if (!id) { setS(null); return; }
    openOfflineDB(ownerKey).sessions.get(id).then((x) => setS(x ?? null));
  }, [ownerKey]);

  const f = useMemo(() => (s ? finishSummary({ ...ctx, sets: s.sets, shortMinutes: s.plan?.minutes ?? null }) : null), [s, ctx]);
  const minutes = s ? Math.max(1, Math.round((new Date(s.finishedAt ?? Date.now()).getTime() - new Date(s.startedAt).getTime()) / 60000)) : 0;

  // a target hit, a goal step or a milestone session gets confetti once, after the numbers land.
  // No haptic: it isn't inside a tap (Finish already gave one).
  useEffect(() => {
    if (!s || !f?.moment) return;
    const key = `rdh:moment:${s.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    const m = f.moment;
    const t = setTimeout(() => celebrate({ level: 4, eyebrow: m.kind === "milestone" ? "Milestone" : "Goal", title: m.title, detail: m.detail, quiet: true, haptic: false }), reduced ? 200 : 1600);
    return () => clearTimeout(t);
  }, [s, f, celebrate, reduced]);

  if (s === undefined) return <ClientShell active="train" hideTabs live><div style={{ height: "100dvh" }} /></ClientShell>;
  const d = (x: number) => (skip || reduced ? 0 : x);
  const done = s?.sets.filter((x) => x.completedAt && x.type !== "warmup") ?? [];
  const byEx = new Map<string, typeof done>();
  for (const x of done) byEx.set(performedId(x), [...(byEx.get(performedId(x)) ?? []), x]);

  return (
    <ClientShell active="train" hideTabs live>
      <div className="cp" onPointerDown={() => setSkip(true)}>
        <motion.div className="label accent" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: d(0.05) }}>Session logged · {s?.title ?? "Done"}</motion.div>
        <motion.h1 className="cp-stamp" initial={reduced ? { opacity: 0 } : { scale: 1.35, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...spring.reward, delay: d(0.1) }}>Done.</motion.h1>
        <motion.div className="cp-underline" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.5, delay: d(0.35), ease: [0.22, 1, 0.36, 1] }} />

        {f ? (
          <>
            <motion.div className="cp-facts" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.snap, delay: d(0.5) }}>
              <div><div className="v num"><AnimatedNumber value={minutes} delay={d(0.55)} durationS={d(0.8) || 0.01} /></div><div className="k">minutes</div></div>
              <div><div className="v num"><AnimatedNumber value={f.workingSets} delay={d(0.6)} durationS={d(0.8) || 0.01} /></div><div className="k">working sets</div></div>
              <div><div className="v num"><AnimatedNumber value={f.exercises} delay={d(0.65)} durationS={d(0.8) || 0.01} /></div><div className="k">{f.exercises === 1 ? "exercise" : "exercises"}</div></div>
            </motion.div>

            {f.records.length > 0 && (
              <motion.section className="cp-prs" aria-label="Personal records" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring.snap, delay: d(0.95) }}>
                <div className="cp-prs-h"><span className="chip solid">PR ×{f.records.length}</span><span className="label" style={{ color: "var(--paper-accent)" }}>Personal records</span></div>
                {f.records.map((p) => (
                  <div key={p.exerciseId} className="cp-pr"><div className="n">{p.name}</div><div className="dt">{recordText(p.record)}</div></div>
                ))}
              </motion.section>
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
