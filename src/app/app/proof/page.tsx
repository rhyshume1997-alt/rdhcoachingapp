import { ProofAsks } from "@/components/live/ProofAsk";
import { requireClient } from "@/server/auth";
import { myAsks } from "@/server/live/proof";

export const metadata = { title: "What Rhys can use" };

export default async function Page() {
  const s = await requireClient();
  const asks = await myAsks({ userId: s.userId, role: "client", clientId: s.clientId });
  return <ProofAsks asks={asks} />;
}
