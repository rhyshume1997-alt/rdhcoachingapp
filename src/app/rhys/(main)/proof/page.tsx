import { ProofPage } from "@/components/live/ProofPage";
import { requireCoach } from "@/server/auth";
import { proofBoard } from "@/server/live/proof";

export const metadata = { title: "Proof" };

export default async function Page() {
  const s = await requireCoach();
  const board = await proofBoard({ userId: s.userId, role: "coach" });
  return <ProofPage board={board} />;
}
