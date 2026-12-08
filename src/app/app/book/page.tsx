import { LiveBook } from "@/components/live/LiveBook";
import { requireClient } from "@/server/auth";
import { myBooking } from "@/server/live/booking";

export const metadata = { title: "Book a session" };

export default async function Page() {
  const s = await requireClient();
  const data = await myBooking({ userId: s.userId, role: "client", clientId: s.clientId });
  return <LiveBook data={data} me={s.clientId} />;
}
