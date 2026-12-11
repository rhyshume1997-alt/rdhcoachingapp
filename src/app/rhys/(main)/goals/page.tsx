import { LiveGoalBoard } from "@/components/live/LiveGoalBoard";
import { DAILY, PageHead } from "@/components/live/PageHead";
import { requireCoach } from "@/server/auth";
import { goalBoard } from "@/server/live/goals";

export const metadata = { title: "Goals & cardio" };

export default async function Page({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const s = await requireCoach();
  const [board, { client }] = await Promise.all([goalBoard({ userId: s.userId, role: "coach" }), searchParams]);
  return (
    <>
      <PageHead eyebrow={DAILY} title="Goals & cardio" sub="Goals to agree, goals you set, and the cardio they do outside the plan." />
      <LiveGoalBoard board={board} preset={client} />
    </>
  );
}
