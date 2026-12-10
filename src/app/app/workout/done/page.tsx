import { LiveDone } from "@/components/live/LiveDone";
import { requireClient } from "@/server/auth";
import { ownerKeyFor } from "@/server/live/owner";
import { finishContext } from "@/server/live/motivation";

export const metadata = { title: "Session logged" };

export default async function Page({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const s = await requireClient();
  const { s: sessionId } = await searchParams;
  const ctx = await finishContext({ userId: s.userId, role: "client", clientId: s.clientId }, sessionId ?? null);
  return <LiveDone ownerKey={ownerKeyFor(s.userId)} ctx={ctx} />;
}
