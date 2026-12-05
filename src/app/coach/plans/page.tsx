import { CoachPlans, type PlansTab } from "@/components/coach/CoachPlans";

export const metadata = { title: "Roadmaps & meal plans" };

export default async function Page({ searchParams }: { searchParams: Promise<{ client?: string; tab?: string }> }) {
  const sp = await searchParams;
  const tab: PlansTab = sp.tab === "meals" ? "meals" : "roadmap";
  return <CoachPlans clientId={sp.client ?? "c1"} tab={tab} />;
}
