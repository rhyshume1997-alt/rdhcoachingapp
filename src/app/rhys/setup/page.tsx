import { LiveSetup } from "@/components/live/LiveSetup";
import { requireCoach } from "@/server/auth";
import { loadSetup } from "@/server/live/coach";
import { railCounts } from "@/server/live/today";

export const metadata = { title: "Questions & habits" };

export default async function Page() {
  const s = await requireCoach();
  const [{ setup, clients }, counts] = await Promise.all([loadSetup(s), railCounts(s)]);
  return <LiveSetup initial={setup} names={Object.fromEntries(clients.map((c) => [c.id, c.name]))} counts={counts} />;
}
