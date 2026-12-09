import { LiveBusiness } from "@/components/live/LiveBusiness";
import { requireCoach } from "@/server/auth";
import { londonDate } from "@/server/env";
import { businessLive } from "@/server/live/billing";

export const metadata = { title: "Payments & referrals" };

export default async function Page() {
  const s = await requireCoach();
  const data = await businessLive({ userId: s.userId, role: "coach" });
  return <LiveBusiness data={data} today={londonDate()} />;
}
