"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { CoachGoalsView } from "@/components/coach/CoachGoalsView";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { agreeGoalAction, archiveGoalAction, setCardioTargetAction, setGoalAction } from "@/server/actions/coach";
import type { GoalBoard } from "@/server/live/goals";

/** Rhys's live goals and cardio. Agreeing and targets save straight away. */
export function LiveGoalBoard({ board }: { board: GoalBoard }) {
  const router = useRouter();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((v) => (v === t ? null : v)), 2600); };
  const [targets, setTargets] = useState<Record<string, number>>({});
  useEffect(() => { setTargets({}); }, [board]);
  const saved = Object.fromEntries(board.cardio.map((r) => [r.clientId, r.target]));
  const cardio = board.cardio.map((r) => ({ ...r, target: targets[r.clientId] ?? r.target }));

  return (
    <div className="cs cu au cg">
      <CoachGoalsView
        today={board.today} goals={board.goals} nameOf={(id) => board.names[id] ?? "Client"} cardio={cardio} flash={flash}
        onAgree={async (g, note) => { const r = await agreeGoalAction(g.id, note); router.refresh(); return r.ok ? null : r.error; }}
        onTarget={(id, m) => setTargets((t) => ({ ...t, [id]: m }))}
        onTargetDone={async (id) => {
          const m = targets[id];
          if (m == null || m === saved[id]) return;
          const r = await setCardioTargetAction(id, m);
          flash(r.ok ? `Saved. ${board.names[id]?.split(" ")[0] ?? "They"} sees ${m} minutes a week.` : r.error);
          router.refresh();
        }}
        onArchive={async (g) => {
          if (!confirm(`Take "${g.title}" off ${board.names[g.clientId]?.split(" ")[0] ?? "their"} goals?`)) return;
          const r = await archiveGoalAction(g.id);
          flash(r.ok ? "Taken off." : r.error);
          router.refresh();
        }}
        side={<SetGoal board={board} flash={flash} />}
      />
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

/** A lift target from Rhys. It shows on the client's goals under "From Rhys". */
function SetGoal({ board, flash }: { board: GoalBoard; flash: (t: string) => void }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [pending, start] = useTransition();
  const [clientId, setClientId] = useState(board.cardio[0]?.clientId ?? "");
  const [exerciseId, setExerciseId] = useState(board.exercises[0]?.id ?? "");
  const [kg, setKg] = useState("");
  const [reps, setReps] = useState("8");
  const [by, setBy] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!board.cardio.length || !board.exercises.length) return null;

  return (
    <section className="au-box" aria-label="Set a lift target">
      <div className="label">Set a lift target</div>
      <div className="cg-set">
        <label><span>Client</span><select value={clientId} onChange={(e) => setClientId(e.target.value)}>{board.cardio.map((c) => <option key={c.clientId} value={c.clientId}>{c.name}</option>)}</select></label>
        <label><span>Lift</span><select value={exerciseId} onChange={(e) => setExerciseId(e.target.value)}>{board.exercises.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <div className="cg-two">
          <label><span>Weight (kg)</span><input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.]/g, ""))} /></label>
          <label><span>Reps</span><input inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, ""))} /></label>
        </div>
        <label><span>By when (optional)</span><input type="date" min={board.today} value={by} onChange={(e) => setBy(e.target.value)} /></label>
        <label><span>Note (optional)</span><input maxLength={200} placeholder="Like 'By the end of this block'" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {error && <p className="lv-msg err" role="alert" style={{ margin: 0 }}>{error}</p>}
        <button className="btn btn-accent" disabled={pending} onClick={() => start(async () => {
          const r = await setGoalAction(clientId, { kind: "lift", title: "", exerciseId, targetKg: Number(kg) || null, reps: Number(reps) || null, by: by || null, note });
          if (!r.ok) { emit("warning"); setError(r.error); return; }
          emit("success"); setError(null); setKg(""); setNote(""); setBy("");
          flash(`Set. ${board.names[clientId]?.split(" ")[0] ?? "They"} sees it on their goals.`);
          router.refresh();
        })}>{pending ? "Saving…" : "Set target"}</button>
      </div>
    </section>
  );
}
