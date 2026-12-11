"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useConfirm } from "@/components/ui/Confirm";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CoachGoalsView } from "@/components/coach/CoachGoalsView";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { agreeGoalAction, archiveGoalAction, setCardioTargetAction, setGoalAction } from "@/server/actions/coach";
import type { GoalKind } from "@/domain/engagement/goals";
import type { GoalBoard } from "@/server/live/goals";

/** Rhys's live goals and cardio. Agreeing and targets save straight away. */
export function LiveGoalBoard({ board, preset }: { board: GoalBoard; preset?: string }) {
  const router = useRouter();
  const [ask, confirmNode] = useConfirm();
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((v) => (v === t ? null : v)), 2600); };
  const [targets, setTargets] = useState<Record<string, number>>({});
  useEffect(() => { setTargets({}); }, [board]);
  const saved = Object.fromEntries(board.cardio.map((r) => [r.clientId, r.target]));
  const cardio = board.cardio.map((r) => ({ ...r, target: targets[r.clientId] ?? r.target }));

  return (
    <div className="cs cu au cg">
      {confirmNode}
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
          const who = board.names[g.clientId]?.split(" ")[0] ?? "their";
          if (!(await ask({ title: "Take this goal off?", body: `"${g.title}" comes off ${who}'s goals. Their logged sets stay.`, yes: "Take it off", no: "Keep it" }))) return;
          const r = await archiveGoalAction(g.id);
          flash(r.ok ? "Taken off." : r.error);
          router.refresh();
        }}
        side={<SetGoal board={board} flash={flash} preset={preset} />}
      />
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

const KINDS: { id: GoalKind; label: string }[] = [
  { id: "lift", label: "A lift" }, { id: "event", label: "A date" }, { id: "consistency", label: "Turning up" }, { id: "other", label: "Something else" },
];

/** A goal from Rhys. It shows on the client's goals under "From Rhys", and they get a notification. */
function SetGoal({ board, flash, preset }: { board: GoalBoard; flash: (t: string) => void; preset?: string }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const [kind, setKind] = useState<GoalKind>("lift");
  const [clientId, setClientId] = useState(board.cardio.find((c) => c.clientId === preset)?.clientId ?? board.cardio[0]?.clientId ?? "");
  const [exerciseId, setExerciseId] = useState(board.exercises[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [kg, setKg] = useState("");
  const [reps, setReps] = useState("8");
  const [perWeek, setPerWeek] = useState("3");
  const [by, setBy] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!board.cardio.length) return null;
  const lift = kind === "lift";

  return (
    <section className="au-box" id="set-goal" aria-label="Set a goal" style={{ scrollMarginTop: 20 }}>
      <div className="label">Set a goal</div>
      <div className="cg-set">
        <label><span>Client</span><select value={clientId} onChange={(e) => setClientId(e.target.value)}>{board.cardio.map((c) => <option key={c.clientId} value={c.clientId}>{c.name}</option>)}</select></label>
        <label><span>Kind</span><select value={kind} onChange={(e) => { setKind(e.target.value as GoalKind); setError(null); }}>{KINDS.filter((k) => k.id !== "lift" || board.exercises.length).map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        {!lift && <label><span>{kind === "event" ? "What's the date for" : "Goal"}</span><input maxLength={60} placeholder={kind === "event" ? "Like 'Holiday' or 'First comp'" : kind === "consistency" ? "Like 'Every planned session'" : "In their words"} value={title} onChange={(e) => setTitle(e.target.value)} /></label>}
        {lift && <label><span>Lift</span><select value={exerciseId} onChange={(e) => setExerciseId(e.target.value)}>{board.exercises.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        {lift && (
          <div className="cg-two">
            <label><span>Weight (kg)</span><input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.]/g, ""))} /></label>
            <label><span>Reps</span><input inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, ""))} /></label>
          </div>
        )}
        {kind === "consistency" && <label><span>Sessions a week</span><input inputMode="numeric" value={perWeek} onChange={(e) => setPerWeek(e.target.value.replace(/\D/g, "").slice(0, 1))} /></label>}
        {kind !== "consistency" && <label><span>{kind === "event" ? "When is it" : "By when (optional)"}</span><input type="date" min={board.today} value={by} onChange={(e) => setBy(e.target.value)} /></label>}
        <label><span>Note (optional)</span><input maxLength={200} placeholder="Like 'By the end of this block'" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {kind === "consistency" && <p className="t-xs dim" style={{ margin: 0 }}>Never more than the sessions you&apos;ve planned for them.</p>}
        {error && <p className="lv-msg err" role="alert" style={{ margin: 0 }}>{error}</p>}
        <button className="btn btn-accent" disabled={pending} onClick={() => start(async () => {
          const r = await setGoalAction(clientId, {
            kind, title: lift ? "" : title, exerciseId: lift ? exerciseId : null, targetKg: lift ? Number(kg) || null : null, reps: lift ? Number(reps) || null : null,
            perWeek: kind === "consistency" ? Number(perWeek) || null : null, by: kind === "consistency" ? null : by || null, note,
          });
          if (!r.ok) { emit("warning"); setError(r.error); return; }
          emit("success"); setError(null); setKg(""); setNote(""); setBy(""); setTitle("");
          flash(`Set. ${board.names[clientId]?.split(" ")[0] ?? "They"} sees it on their goals.`);
          router.refresh();
        })}>{pending ? "Saving…" : "Set goal"}</button>
      </div>
    </section>
  );
}
