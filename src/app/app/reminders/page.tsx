import { ClientShell } from "@/components/client/ClientShell";
import { LiveReminders } from "@/components/live/LiveReminders";
import { requireClient } from "@/server/auth";
import { londonDate } from "@/server/env";
import { myReminders } from "@/server/live/reminders";

export const metadata = { title: "Reminders" };

export default async function Page() {
  const s = await requireClient();
  const data = await myReminders({ userId: s.userId, role: "client", clientId: s.clientId });
  return <ClientShell active="today" live><LiveReminders data={data} today={londonDate()} /></ClientShell>;
}
