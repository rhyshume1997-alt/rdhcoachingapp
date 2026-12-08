import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveRoadmapEditor } from "@/components/live/LiveRoadmapEditor";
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
      <div className="mh">
        <div>
          <div className="label"><Link href={`/rhys/clients/${id}`} style={{ color: "inherit" }}>{c.name}</Link></div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Roadmap</h1>
          <div className="sub">The phases you&apos;ve planned and what on track means for each. Status comes from their logs, last two full weeks.</div>
        </div>
      </div>
      <section className="lv-sec">
        <LiveRoadmapEditor clientId={id} first={c.name.split(" ")[0]!} saved={saved} lifts={lifts} />
      </section>
    </>
  );
}
