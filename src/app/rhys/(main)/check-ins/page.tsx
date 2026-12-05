import { CheckinView } from "@/components/live/CheckinView";
import { requireCoach } from "@/server/auth";
import { listCheckins } from "@/server/live/coach";

export const metadata = { title: "Check-ins" };

export default async function Page() {
  const s = await requireCoach();
  const rows = await listCheckins(s, { limit: 40 });
  const waiting = rows.filter((r) => !r.reply);
  return (
    <>
      <div className="mh"><div><div className="label">This week</div><h1 className="d-xl" style={{ margin: "8px 0 0" }}>Check-ins</h1><div className="sub">{waiting.length} waiting for a reply.</div></div></div>
      <section className="lv-sec">
        {rows.length === 0 && <p className="sub">Nothing in yet.</p>}
        {rows.map((r) => <CheckinView key={r.id} c={r} showName />)}
      </section>
    </>
  );
}
