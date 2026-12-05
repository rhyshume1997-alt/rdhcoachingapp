import { LiveDone } from "@/components/live/LiveDone";
import { requireClient } from "@/server/auth";
import { listExercises } from "@/server/live/coach";
import { ownerKeyFor } from "@/server/live/owner";

export const metadata = { title: "Session logged" };

export default async function Page() {
  const s = await requireClient();
  const lib = await listExercises({ userId: s.userId, role: "client" });
  return <LiveDone ownerKey={ownerKeyFor(s.userId)} names={Object.fromEntries(lib.map((e) => [e.id, e.name]))} />;
}
