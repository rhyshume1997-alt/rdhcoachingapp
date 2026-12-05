"use client";

import { keepForm } from "./keep-form";
import { useActionState } from "react";
import { logFoodAction } from "@/server/actions/client";

export function FoodForm({ today }: { today: { proteinG: number | null; carbsG: number | null; fatG: number | null } | null }) {
  const [s, act, pending] = useActionState(logFoodAction, {});
  return (
    <form onSubmit={keepForm(act)} className="lv-form">
      <div className="lv-grid3">
        <label className="st-field"><span>Protein (g)</span><input name="protein" inputMode="numeric" pattern="[0-9]*" defaultValue={today?.proteinG ?? ""} /></label>
        <label className="st-field"><span>Carbs (g)</span><input name="carbs" inputMode="numeric" pattern="[0-9]*" defaultValue={today?.carbsG ?? ""} /></label>
        <label className="st-field"><span>Fat (g)</span><input name="fat" inputMode="numeric" pattern="[0-9]*" defaultValue={today?.fatG ?? ""} /></label>
      </div>
      {s.error && <p className="lv-err" role="alert">{s.error}</p>}
      {s.ok && <p className="lv-ok" role="status">Saved for today.</p>}
      <button className="btn btn-accent btn-lg btn-block" type="submit" disabled={pending}>{pending ? "Saving…" : "Save today's totals"}</button>
    </form>
  );
}
