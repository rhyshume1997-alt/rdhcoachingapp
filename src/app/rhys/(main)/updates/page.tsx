import { LiveUpdates } from "@/components/live/LiveUpdates";
import { requireCoach } from "@/server/auth";
import { loadUpdates } from "@/server/live/from-rhys";

export const metadata = { title: "Updates" };

export default async function Page() {
  const s = await requireCoach();
  const u = await loadUpdates(s);
  return (
    <>
      <div className="mh"><div><div className="label">From Rhys</div><h1 className="d-xl" style={{ margin: "8px 0 0" }}>Updates</h1><div className="sub">Announcements and PDFs. Clients only ever see what&apos;s for them, never who else got it.</div></div></div>
      <LiveUpdates announcements={u.announcements} files={u.files} tiers={u.tiers} clients={u.clients} />
    </>
  );
}
