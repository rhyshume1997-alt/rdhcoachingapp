import { RecordingGuard } from "@/components/live/RecordMode";
import { RhysRail } from "@/components/live/RhysRail";
import { requireCoach } from "@/server/auth";
import { railCounts } from "@/server/live/today";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const s = await requireCoach();
  const counts = await railCounts(s);
  return (
    <div className="cw lv">
      <RhysRail counts={counts} />
      <main className="main">{children}</main>
      <RecordingGuard />
    </div>
  );
}
