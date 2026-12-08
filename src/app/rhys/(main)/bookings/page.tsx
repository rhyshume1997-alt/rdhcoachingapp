import { LiveDiary } from "@/components/live/LiveDiary";
import { addDays, weekdayOf } from "@/domain/coaching/booking";
import { requireCoach } from "@/server/auth";
import { loadDiary, londonNow } from "@/server/live/booking";

export const metadata = { title: "Bookings" };

export default async function Page({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const s = await requireCoach();
  const w = Math.max(0, Math.min(52, Math.trunc(Number((await searchParams).week ?? 0)) || 0));
  const today = londonNow().date;
  const monday = addDays(addDays(today, 1 - weekdayOf(today)), 7 * w);
  const diary = await loadDiary({ userId: s.userId, role: "coach" }, monday);
  return (
    <>
      <div className="mh">
        <div>
          <div className="label">Sessions</div>
          <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Bookings</h1>
          <div className="sub">Tap a free slot to grey it out, tap it again to open it. Clients see it as &quot;Not available&quot;, never why. Greying out never cancels a booking.</div>
        </div>
      </div>
      <LiveDiary diary={diary} week={w} />
    </>
  );
}
