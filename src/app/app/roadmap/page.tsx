import { RoadmapView } from "@/components/client/RoadmapView";
import { requireClient } from "@/server/auth";
import { myRoadmap } from "@/server/live/roadmap";

export const metadata = { title: "Roadmap" };

export default async function Page() {
  const s = await requireClient();
  const r = await myRoadmap({ userId: s.userId, role: "client", clientId: s.clientId });
  return <RoadmapView roadmap={r.roadmap} current={r.current} week={r.week} results={r.results} overall={r.overall} today={r.today} hydrated live progressHref="/app/progress" map={r.map} />;
}
