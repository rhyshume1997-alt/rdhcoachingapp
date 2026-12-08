import { LiveGoals } from "@/components/live/LiveGoals";
import { requireClient } from "@/server/auth";
import { myGoals } from "@/server/live/goals";

export const metadata = { title: "Goals" };

export default async function Page() {
  const s = await requireClient();
  return <LiveGoals data={await myGoals({ userId: s.userId, role: "client", clientId: s.clientId })} />;
}
