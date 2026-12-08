import { LiveFromRhys } from "@/components/live/LiveFromRhys";
import { requireClient } from "@/server/auth";
import { fromRhys } from "@/server/live/from-rhys";

export const metadata = { title: "From Rhys" };

export default async function Page({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const s = await requireClient();
  const data = await fromRhys({ userId: s.userId, role: "client", clientId: s.clientId });
  const { open } = await searchParams;
  return <LiveFromRhys data={data} open={typeof open === "string" ? open : undefined} />;
}
