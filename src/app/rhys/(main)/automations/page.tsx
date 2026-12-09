import { LiveAutomations } from "@/components/live/LiveAutomations";
import { requireCoach } from "@/server/auth";
import { vapidPublicKey } from "@/server/push";
import { automationBoard } from "@/server/live/reminders";

export const metadata = { title: "Reminders" };

export default async function Page() {
  const s = await requireCoach();
  const b = await automationBoard({ userId: s.userId, role: "coach" });
  return <LiveAutomations autos={b.autos} clients={b.clients} today={b.today} pushReady={b.pushReady} emailReady={b.emailReady} vapidKey={vapidPublicKey()} />;
}
