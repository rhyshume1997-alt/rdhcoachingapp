import { RhysRail } from "@/components/live/RhysRail";
import { requireCoach } from "@/server/auth";
import { listCheckins } from "@/server/live/coach";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const s = await requireCoach();
  const waiting = (await listCheckins(s, { waitingOnly: true, limit: 100 })).length;
  return (
    <div className="cw lv">
      <RhysRail waiting={waiting} />
      <main className="main">{children}</main>
    </div>
  );
}
