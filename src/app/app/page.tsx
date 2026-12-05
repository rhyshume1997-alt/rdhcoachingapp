import { LiveToday } from "@/components/live/LiveToday";
import { requireClient } from "@/server/auth";
import { getToday } from "@/server/live/client";

export const metadata = { title: "Today" };

export default async function Page() {
  const s = await requireClient();
  const t = await getToday({ userId: s.userId, role: "client", clientId: s.clientId });
  return <LiveToday t={t} />;
}
