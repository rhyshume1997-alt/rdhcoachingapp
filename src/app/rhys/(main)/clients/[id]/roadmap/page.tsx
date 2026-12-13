import { notFound } from "next/navigation";
import { LiveRoadmapEditor } from "@/components/live/LiveRoadmapEditor";
import { LiveRoadmapPlan } from "@/components/live/LiveRoadmapPlan";
import { requireCoach } from "@/server/auth";
import { getClient } from "@/server/live/coach";
import { clientRoadmap } from "@/server/live/roadmap";

export const metadata = { title: "Roadmap" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireCoach();
  const { id } = await params;
  const c = await getClient(s, id);
  const r = c ? await clientRoadmap(s, id) : null;
  if (!c || !r) notFound();
  const { lifts, ...saved } = r;
  return (
    <>
      <p className="lv-lead">The phases you&apos;ve planned and what on track means for each. Status comes from their logs, last two full weeks.</p>
      <section className="lv-sec">
        <LiveRoadmapEditor clientId={id} first={c.name.split(" ")[0]!} saved={saved} lifts={lifts} />
      </section>
      <section className="lv-sec">
        <LiveRoadmapPlan clientId={id} first={c.name.split(" ")[0]!}
          roadmap={saved.roadmap} plan={saved.plan} showWeight={saved.roadmap?.showWeight ?? true} />
      </section>
    </>
  );
}
