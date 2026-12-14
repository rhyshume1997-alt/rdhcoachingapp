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
import { myMoveUp } from "@/server/live/ladder";
import { movedUpLine } from "@/domain/coaching/tier-ladder";
import { startsNow } from "@/server/live/walkthrough";
import { Walkthrough } from "@/components/live/Walkthrough";
import { CLIENT_WALK } from "@/domain/coaching/walkthrough";
import { pushConfigured, vapidPublicKey } from "@/server/push";

export const metadata = { title: "Today" };

export default async function Page({ searchParams }: { searchParams: Promise<{ tour?: string }> }) {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  // last month's Wrapped sits on Today for the first week of the month (it stays on Progress all month)
  // the first-login walkthrough: whether it starts by itself on this visit (read only), or "Show me round again"
  const [t, news, booking, unread, m, g, td, w, intake, asks, daily, walk, sp, movedUp] = await together(who, () => Promise.all([getToday(who), todayAnnouncement(who), bookingSummary(who), unreadCount(who), myMotivation(who), myGame(who), myTrainingDays(who),
    wrappedOnToday(londonDate()) ? myWrapped(who) : Promise.resolve(null), intakePending(who), openAskCount(who), myDaily(who), startsNow(who, s.tokenHash), searchParams, myMoveUp(who)]));
  return (
    <>
      <LiveToday t={t} news={news} booking={booking} unread={unread} m={m} g={g} owner={s.userId} wrapped={w?.name ?? null} trainingDays={td} intake={intake} asks={asks} daily={daily} movedUp={movedUp ? { id: movedUp.id, text: movedUpLine(movedUp.tier) } : null} vapidKey={pushConfigured() ? vapidPublicKey() : ""} />
      <Walkthrough steps={CLIENT_WALK} auto={walk} replay={sp.tour === "1"} home="/app" />
    </>
  );
}
