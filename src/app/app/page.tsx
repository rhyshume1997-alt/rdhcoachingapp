import { LiveToday } from "@/components/live/LiveToday";
import { requireClient } from "@/server/auth";
import { together } from "@/server/db";
import { getToday } from "@/server/live/client";
import { todayAnnouncement } from "@/server/live/from-rhys";
import { bookingSummary } from "@/server/live/booking";
import { myTrainingDays, unreadCount } from "@/server/live/reminders";
import { myMotivation } from "@/server/live/motivation";
import { myGame } from "@/server/live/game";
import { myWrapped } from "@/server/live/hooks";
import { wrappedOnToday } from "@/domain/engagement/hooks";
import { londonDate } from "@/server/env";
import { intakePending } from "@/server/live/questions";
import { openAskCount } from "@/server/live/proof";
import { myDaily } from "@/server/live/daily";

export const metadata = { title: "Today" };

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  // last month's Wrapped sits on Today for the first week of the month (it stays on Progress all month)
  const [t, news, booking, unread, m, g, td, w, intake, asks, daily] = await together(who, () => Promise.all([getToday(who), todayAnnouncement(who), bookingSummary(who), unreadCount(who), myMotivation(who), myGame(who), myTrainingDays(who),
    wrappedOnToday(londonDate()) ? myWrapped(who) : Promise.resolve(null), intakePending(who), openAskCount(who), myDaily(who)]));
  return <LiveToday t={t} news={news} booking={booking} unread={unread} m={m} g={g} owner={s.userId} wrapped={w?.name ?? null} trainingDays={td} intake={intake} asks={asks} daily={daily} />;
}
