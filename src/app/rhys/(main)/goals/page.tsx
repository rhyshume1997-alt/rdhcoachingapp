import { LiveGoalBoard } from "@/components/live/LiveGoalBoard";
import { requireCoach } from "@/server/auth";
import { goalBoard } from "@/server/live/goals";

export const metadata = { title: "Goals & cardio" };

export default async function Page() {
  const s = await requireCoach();
  const board = await goalBoard({ userId: s.userId, role: "coach" });
  return (
    <>
      <div className="mh">
        <div>
          <div className="label">Clients</div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Goals & cardio</h1>
          <div className="sub">Goals clients set themselves, waiting for a yes from you. Lift targets you set. And the cardio they do outside the plan.</div>
        </div>
      </div>
      <LiveGoalBoard board={board} />
    </>
  );
}
