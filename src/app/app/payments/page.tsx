import { LivePayments } from "@/components/live/LivePayments";
import { requireClient } from "@/server/auth";
import { myPayments } from "@/server/live/payments";

export const metadata = { title: "Payments" };

export default async function Page() {
  const s = await requireClient();
  const p = await myPayments({ userId: s.userId, role: "client", clientId: s.clientId });
  return <LivePayments p={p} />;
}
