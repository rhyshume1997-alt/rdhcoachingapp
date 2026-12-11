import { LiveBook } from "@/components/live/LiveBook";
import { requireClient } from "@/server/auth";
import { myCalendar } from "@/server/live/calendar";

export const metadata = { title: "Book a session" };

export default async function Page() {
  const s = await requireClient();
  const data = await myCalendar({ userId: s.userId, role: "client", clientId: s.clientId });
  return <LiveBook data={data} me={s.clientId} />;
}
