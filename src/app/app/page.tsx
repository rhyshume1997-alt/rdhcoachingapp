import { LiveToday } from "@/components/live/LiveToday";
import { requireClient } from "@/server/auth";
import { getToday } from "@/server/live/client";
import { todayAnnouncement } from "@/server/live/from-rhys";
import { bookingSummary } from "@/server/live/booking";
import { unreadCount } from "@/server/live/reminders";
import { openAskCount } from "@/server/live/proof";

export const metadata = { title: "Today" };

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [t, news, booking, unread, asks] = await Promise.all([getToday(who), todayAnnouncement(who), bookingSummary(who), unreadCount(who), openAskCount(who)]);
  return <LiveToday t={t} news={news} booking={booking} unread={unread} asks={asks} />;
}
