import { LiveSync } from "@/components/live/LiveSync";
import { requireClient } from "@/server/auth";
import { ownerKeyFor } from "@/server/live/owner";
import "@/components/live/live.css";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const s = await requireClient();
  return (
    <>
      {children}
      <LiveSync ownerKey={ownerKeyFor(s.userId)} />
    </>
  );
}
