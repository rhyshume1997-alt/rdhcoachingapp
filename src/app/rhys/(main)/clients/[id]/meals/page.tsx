import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveMealEditor } from "@/components/live/LiveMealEditor";
import { requireCoach } from "@/server/auth";
import { getClient } from "@/server/live/coach";
import { coachMealPlan } from "@/server/live/meals";

export const metadata = { title: "Meal plan" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireCoach();
  const { id } = await params;
  const c = await getClient(s, id);
  const data = c ? await coachMealPlan(s, id) : null;
  if (!c || !data) notFound();
  return (
    <>
      <div className="mh">
        <div>
          <div className="label"><Link href={`/rhys/clients/${id}`} style={{ color: "inherit" }}>{c.name}</Link></div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Meal plan</h1>
          <div className="sub">Foods from CoFID or a packet label only. Checked against {data.first}&apos;s targets. Nothing changes on their phone until you publish.</div>
        </div>
      </div>
      <section className="lv-sec">
        <LiveMealEditor clientId={id} data={data} />
      </section>
    </>
  );
}
