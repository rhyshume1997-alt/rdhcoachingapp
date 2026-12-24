import { LiveAutomations } from "@/components/live/LiveAutomations";
import { requireCoach } from "@/server/auth";
import { vapidPublicKey } from "@/server/push";
import { autoMessageRules, whatsappIsOn } from "@/server/live/auto-messages";
import { automationBoard } from "@/server/live/reminders";

export const metadata = { title: "Reminders" };

export default async function Page() {
  const s = await requireCoach();
  const who = { userId: s.userId, role: "coach" as const };
  const [b, rules, whatsappOn] = await Promise.all([automationBoard(who), autoMessageRules(who), whatsappIsOn(who)]);
  return <LiveAutomations autos={b.autos} clients={b.clients} today={b.today} pushReady={b.pushReady} emailReady={b.emailReady} vapidKey={vapidPublicKey()} rules={rules} whatsappOn={whatsappOn} />;
}
