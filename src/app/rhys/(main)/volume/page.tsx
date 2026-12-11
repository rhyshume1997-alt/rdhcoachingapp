import { PageHead, SETUP } from "@/components/live/PageHead";
import { BACK_TO_SETUP } from "@/components/live/setup-pages";
import { VolumeRangesEditor } from "@/components/live/VolumePanel";
import { requireCoach } from "@/server/auth";
import { loadRanges } from "@/server/live/volume";

export const metadata = { title: "Weekly sets" };

/** Rhys's ranges for the red, amber and green next to the programme editor. Only he sees any of it. */
export default async function Page() {
  const s = await requireCoach();
  const ranges = await loadRanges(s);
  return (
    <>
      <PageHead back={BACK_TO_SETUP} eyebrow={SETUP} title="Weekly sets" sub="The ranges behind the sets-a-week marker in the programme editor. Clients never see it." />
      <section className="lv-sec"><VolumeRangesEditor initial={ranges} /></section>
    </>
  );
}
