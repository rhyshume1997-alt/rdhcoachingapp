import { CoachOnboarding, type OnbTab } from "@/components/coach/CoachOnboarding";

export const metadata = { title: "Onboarding" };

export default async function Page({ searchParams }: { searchParams: Promise<{ client?: string; tab?: string }> }) {
  const sp = await searchParams;
  const tab: OnbTab = sp.tab === "steps" ? "steps" : "clients";
  return <CoachOnboarding clientId={sp.client ?? "c1"} tab={tab} />;
}
