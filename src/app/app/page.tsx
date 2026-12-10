import { LiveToday } from "@/components/live/LiveToday";
import { requireClient } from "@/server/auth";
import { getToday } from "@/server/live/client";
import { todayAnnouncement } from "@/server/live/from-rhys";
import { bookingSummary } from "@/server/live/booking";
import { unreadCount } from "@/server/live/reminders";
import { intakePending } from "@/server/live/questions";

export const metadata = { title: "Today" };

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [t, news, booking, unread, intake] = await Promise.all([getToday(who), todayAnnouncement(who), bookingSummary(who), unreadCount(who), intakePending(who)]);
  return <LiveToday t={t} news={news} booking={booking} unread={unread} intake={intake} />;
}
