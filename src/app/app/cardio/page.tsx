import { LiveCardio } from "@/components/live/LiveCardio";
import { requireClient } from "@/server/auth";
import { myCardio } from "@/server/live/goals";

export const metadata = { title: "Log cardio" };

export default async function Page() {
  const s = await requireClient();
  return <LiveCardio data={await myCardio({ userId: s.userId, role: "client", clientId: s.clientId })} />;
}
