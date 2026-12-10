import { LiveBadges } from "@/components/live/LiveBadges";
import { requireClient } from "@/server/auth";
import { myGame } from "@/server/live/game";

export const metadata = { title: "Level and badges" };

export default async function Page() {
  const s = await requireClient();
  const g = await myGame({ userId: s.userId, role: "client", clientId: s.clientId });
  return <LiveBadges level={g.level} badges={g.badges} owner={s.userId} />;
}
