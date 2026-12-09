"use client";

import { ProtoBar } from "./ClientShell";
import { MealPlanView } from "./MealPlanView";
import { foodIndex } from "@/domain/nutrition/foods";
import { nutrition } from "@/prototype/fixtures";
import { useMeals } from "@/prototype/plans-store";
import { DEMO_CLIENT_ID } from "@/prototype/setup-store";

/** The demo meal plan: the shared view, kept in this browser. */
export function FoodPage() {
  const [state, setState, hydrated] = useMeals();
  const plan = state.plans[DEMO_CLIENT_ID]?.published ?? null;
  return (
    <MealPlanView
      plan={plan} foods={foodIndex(state.labelFoods)} targets={nutrition} swaps={state.swaps[DEMO_CLIENT_ID] ?? {}} hydrated={hydrated}
      protoBar={<ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/coach/plans?tab=meals", label: "Rhys builds it →" }]} />}
      onSwap={async (key, item) => {
        setState((s) => {
          const mine = { ...(s.swaps[DEMO_CLIENT_ID] ?? {}) };
          if (item) mine[key] = item; else delete mine[key];
          return { ...s, swaps: { ...s.swaps, [DEMO_CLIENT_ID]: mine } };
        });
        return null;
      }}
    />
  );
}
