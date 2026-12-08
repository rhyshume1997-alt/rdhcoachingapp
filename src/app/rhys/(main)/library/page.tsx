import Link from "next/link";
import { LiveLibrary } from "@/components/live/LiveLibrary";
import { requireCoach } from "@/server/auth";
import { coachLibrary } from "@/server/live/library";

export const metadata = { title: "Library" };

export default async function Page() {
  const s = await requireCoach();
  const lib = await coachLibrary({ userId: s.userId, role: "coach" });
  return (
    <>
      <div className="mh">
        <div>
          <div className="label">Content</div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Library</h1>
          <div className="sub">What clients can read and watch. Each tier only sees what you aim at it. PDFs go in <Link href="/rhys/updates">Updates</Link>, and exercise demos on each <Link href="/rhys/exercises">exercise</Link>.</div>
        </div>
      </div>
      <LiveLibrary lib={lib} />
    </>
  );
}
