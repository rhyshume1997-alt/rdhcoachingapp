import { LiveDone } from "@/components/live/LiveDone";
import { requireClient } from "@/server/auth";
import { together } from "@/server/db";
import { ownerKeyFor } from "@/server/live/owner";
import { finishContext } from "@/server/live/motivation";
import { finishGame } from "@/server/live/game";

export const metadata = { title: "Session logged" };

export default async function Page({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const s = await requireClient();
  const { s: sessionId } = await searchParams;
  const who = { userId: s.userId, role: "client" as const, clientId: s.clientId };
  const [ctx, game] = await together(who, () => Promise.all([finishContext(who, sessionId ?? null), finishGame(who)]));
  return <LiveDone ownerKey={ownerKeyFor(s.userId)} ctx={ctx} game={game} owner={s.userId} />;
}
