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
      <p className="lv-lead">Foods from CoFID or a packet label only. Checked against {data.first}&apos;s targets. Nothing changes on their phone until you publish.</p>
      <section className="lv-sec">
        <LiveMealEditor clientId={id} data={data} />
      </section>
    </>
  );
}
