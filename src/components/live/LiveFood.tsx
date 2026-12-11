"use client";

import { safeAction } from "@/components/feedback/useSafeTransition";
import { keepForm } from "./keep-form";
import { useActionState, useEffect } from "react";
import { logFoodAction } from "@/server/actions/client";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";

export function FoodForm({ today }: { today: { proteinG: number | null; carbsG: number | null; fatG: number | null } | null }) {
  const [s, act, pending] = useActionState(safeAction(logFoodAction), {});
  const { emit } = useFeedback();
  const toast = useToast();
  useEffect(() => { if (s.ok) toast({ title: "Saved", body: "Rhys can see today's totals." }); }, [s, toast]);
  const submit = keepForm(act);
  return (
    <form onSubmit={(e) => { emit("confirm"); submit(e); }} className="lv-form">
      <div className="lv-grid3">
        <label className="st-field"><span>Protein (g)</span><input name="protein" inputMode="numeric" pattern="[0-9]*" defaultValue={today?.proteinG ?? ""} /></label>
        <label className="st-field"><span>Carbs (g)</span><input name="carbs" inputMode="numeric" pattern="[0-9]*" defaultValue={today?.carbsG ?? ""} /></label>
        <label className="st-field"><span>Fat (g)</span><input name="fat" inputMode="numeric" pattern="[0-9]*" defaultValue={today?.fatG ?? ""} /></label>
      </div>
      {s.error && <p className="lv-err" role="alert">{s.error}</p>}
      <button className="btn btn-accent btn-lg btn-block" type="submit" disabled={pending}>{pending ? "Saving…" : "Save today's totals"}</button>
    </form>
  );
}
