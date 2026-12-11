import { LiveLibrary } from "@/components/live/LiveLibrary";
import { requireCoach } from "@/server/auth";
import { coachLibrary } from "@/server/live/library";

export const metadata = { title: "Library" };

export default async function Page() {
  const s = await requireCoach();
  const lib = await coachLibrary({ userId: s.userId, role: "coach" });
  // the library draws the page header, so Add something can sit in its top-right slot
  return <LiveLibrary lib={lib} />;
}
