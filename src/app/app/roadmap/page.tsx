import { RoadmapView } from "@/components/client/RoadmapView";
import { goalsOnRoadmap } from "@/domain/coaching/roadmap-plan";
import { requireClient } from "@/server/auth";
import { myGoals } from "@/server/live/goals";
import { myRoadmap } from "@/server/live/roadmap";

export const metadata = { title: "Roadmap" };

export default async function Page() {
  const s = await requireClient();
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [r, g] = await Promise.all([myRoadmap(who), myGoals(who)]);
  const goals = goalsOnRoadmap([...g.rhys, ...g.mine], g.lifts, r.roadmap, r.today);
  return <RoadmapView roadmap={r.roadmap} current={r.current} week={r.week} results={r.results} overall={r.overall} today={r.today} hydrated live progressHref="/app/progress" map={r.map}
    plan={r.plan} goals={goals} goalsHref="/app/goals" />;
}
