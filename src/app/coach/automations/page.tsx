import { CoachAutomations, type AutoTab } from "@/components/coach/CoachAutomations";

export const metadata = { title: "Automations" };

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; client?: string }> }) {
  const sp = await searchParams;
  const tab: AutoTab = sp.tab === "you" ? "you" : "clients";
  return <CoachAutomations tab={tab} clientId={sp.client ?? "c1"} />;
}
