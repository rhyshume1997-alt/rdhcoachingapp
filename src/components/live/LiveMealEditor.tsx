"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MealPlanEditorView } from "@/components/coach/MealPlanEditorView";
import { spring } from "@/lib/motion/tokens";
import type { MealPlanBody } from "@/domain/nutrition/meal-plans";
import { addLabelFoodAction, discardMealDraftAction, publishMealPlanAction, saveMealDraftAction } from "@/server/actions/coach";
import type { CoachMealPlan } from "@/server/live/meals";

/** Edits save as a draft a moment after Rhys stops typing. The client keeps the live plan until Publish. */
export function LiveMealEditor({ clientId, data }: { clientId: string; data: CoachMealPlan }) {
  const router = useRouter();
  const [body, setBody] = useState<MealPlanBody | null>(data.draft ?? data.published?.body ?? null);
  const [hasDraft, setHasDraft] = useState(!!data.draft);
  const [saveState, setSaveState] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast((v) => (v === t ? null : v)), 2600); };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Promise<unknown> | null>(null);
  const latest = useRef<MealPlanBody | null>(null);

  const save = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const next = latest.current;
    if (!next) return null;
    latest.current = null;
    setSaveState("Saving…");
    const p = saveMealDraftAction(clientId, next);
    pending.current = p;
    const r = await p;
    if (!r.ok) { setSaveState(""); flash(r.error); return r.error; }
    setSaveState("Draft saved.");
    return null;
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const foods = Object.fromEntries(data.foods.map((f) => [f.id, f]));
  return (
    <div className="cs cu cp">
      <MealPlanEditorView
        first={data.first} body={body} published={data.published} hasDraft={hasDraft}
        foods={foods} labelFoods={data.foods.filter((f) => f.source === "label")} targets={data.targets} swaps={data.swaps} flash={flash} saveState={saveState}
        onChange={(next) => {
          setBody(next); setHasDraft(true); latest.current = next; setSaveState("");
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(save, 700);
        }}
        onDiscard={async () => {
          if (timer.current) clearTimeout(timer.current);
          latest.current = null;
          await pending.current;
          await discardMealDraftAction(clientId);
          setBody(data.published?.body ?? null); setHasDraft(false); setSaveState("");
          flash("Changes thrown away.");
          router.refresh();
        }}
        onPublish={async () => {
          const err = await save();
          if (err) return err;
          await pending.current;
          const r = await publishMealPlanAction(clientId);
          if (!r.ok) return r.error;
          setHasDraft(false); setSaveState("");
          router.refresh();
          return null;
        }}
        onAddLabelFood={async (f) => {
          const r = await addLabelFoodAction(f);
          router.refresh();
          return r.ok ? null : r.error;
        }}
      />
      <AnimatePresence>
        {toast && <motion.div className="cs-toast" role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={spring.snap}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}
