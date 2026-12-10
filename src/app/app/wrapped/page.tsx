import { redirect } from "next/navigation";
import { LiveWrapped } from "@/components/live/LiveWrapped";
import { requireClient } from "@/server/auth";
import { myWrapped } from "@/server/live/hooks";

export const metadata = { title: "Your month, wrapped" };

export default async function Page() {
  const s = await requireClient();
  const w = await myWrapped({ userId: s.userId, role: "client", clientId: s.clientId });
  if (!w) redirect("/app/progress");
  return <LiveWrapped w={w} next="/app/progress" />;
}
