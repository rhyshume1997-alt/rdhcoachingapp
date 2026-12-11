import { TeamWins } from "@/components/live/TeamWins";
import { requireClient } from "@/server/auth";
import { together } from "@/server/db";
import { myWins, teamFeed } from "@/server/live/team";

export const metadata = { title: "Team wins" };

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [feed, mine] = await together(who, () => Promise.all([teamFeed(who), myWins(who)]));
  return <TeamWins feed={feed} wins={mine.wins} liftingLab={mine.liftingLab} />;
}
