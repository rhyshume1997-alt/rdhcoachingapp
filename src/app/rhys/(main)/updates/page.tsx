import { LiveUpdates } from "@/components/live/LiveUpdates";
import { PageHead, SETUP } from "@/components/live/PageHead";
import { BACK_TO_SETUP } from "@/components/live/setup-pages";
import { requireCoach } from "@/server/auth";
import { loadUpdates } from "@/server/live/from-rhys";

export const metadata = { title: "Announcements" };

export default async function Page() {
  const s = await requireCoach();
  const u = await loadUpdates(s);
  return (
    <>
      <PageHead back={BACK_TO_SETUP} eyebrow={SETUP} title="Announcements" sub={<>News and PDFs. Clients only ever see what&apos;s for them, never who else got it.</>} />
      <LiveUpdates announcements={u.announcements} files={u.files} tiers={u.tiers} clients={u.clients} />
    </>
  );
}
