import { ProofPage } from "@/components/live/ProofPage";
import { requireCoach } from "@/server/auth";
import { together } from "@/server/db";
import { proofBoard } from "@/server/live/proof";
import { coachTeamWins } from "@/server/live/team";

export const metadata = { title: "Reviews & wins" };

export default async function Page() {
  const s = await requireCoach();
  const who = { userId: s.userId, role: "coach" as const };
  const [board, team] = await together(who, () => Promise.all([proofBoard(who), coachTeamWins(who)]));
  return <ProofPage board={board} team={team} />;
}
