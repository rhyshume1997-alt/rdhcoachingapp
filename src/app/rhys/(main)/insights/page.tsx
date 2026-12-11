import { InsightsPage } from "@/components/live/InsightsPage";
import { parsePeriod } from "@/domain/business/insights";
import { requireCoach } from "@/server/auth";
import { insights } from "@/server/live/insights";

export const metadata = { title: "Numbers" };

export default async function Page({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const s = await requireCoach();
  const { p } = await searchParams;
  const d = await insights({ userId: s.userId, role: "coach" }, parsePeriod(p));
  return <InsightsPage d={d} />;
}
