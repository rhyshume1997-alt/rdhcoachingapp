import { LiveMeals } from "@/components/live/LiveMeals";
import { requireClient } from "@/server/auth";
import { myMealPlan } from "@/server/live/meals";

export const metadata = { title: "Meal plan" };

export default async function Page() {
  const s = await requireClient();
  return <LiveMeals data={await myMealPlan({ userId: s.userId, role: "client", clientId: s.clientId })} />;
}
