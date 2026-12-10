import { LiveToday } from "@/components/live/LiveToday";
import { requireClient } from "@/server/auth";
import { getToday } from "@/server/live/client";
import { todayAnnouncement } from "@/server/live/from-rhys";
import { bookingSummary } from "@/server/live/booking";
import { unreadCount } from "@/server/live/reminders";
import { myMotivation } from "@/server/live/motivation";
import { myGame } from "@/server/live/game";

export const metadata = { title: "Today" };

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [t, news, booking, unread, m, g] = await Promise.all([getToday(who), todayAnnouncement(who), bookingSummary(who), unreadCount(who), myMotivation(who), myGame(who)]);
  return <LiveToday t={t} news={news} booking={booking} unread={unread} m={m} g={g} owner={s.userId} />;
}
