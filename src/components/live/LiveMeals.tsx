"use client";

import { useRouter } from "next/navigation";
import { MealPlanView } from "@/components/client/MealPlanView";
import { setMealSwapAction } from "@/server/actions/client";
import type { MyMealPlan } from "@/server/live/meals";

/** The live meal plan. Swaps are worked out on the server from Rhys's item. */
export function LiveMeals({ data }: { data: MyMealPlan }) {
  const router = useRouter();
  return (
    <MealPlanView
      plan={data.plan} foods={Object.fromEntries(data.foods.map((f) => [f.id, f]))} targets={data.targets} swaps={data.swaps} hydrated live
      onSwap={async (key, item) => {
        const [, mealId, idx] = key.split(":");
        const r = await setMealSwapAction(mealId!, Number(idx), item?.foodId ?? null);
        router.refresh();
        return r.ok ? null : r.error;
      }}
    />
  );
}
