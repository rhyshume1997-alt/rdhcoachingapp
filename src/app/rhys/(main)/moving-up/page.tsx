import { PageHead, SETUP } from "@/components/live/PageHead";
import { BACK_TO_SETUP } from "@/components/live/setup-pages";
import { LadderSettingsEditor } from "@/components/live/LadderButtons";
import { requireCoach } from "@/server/auth";
import { ladderSettings } from "@/server/live/ladder";

export const metadata = { title: "Moving up" };

/** Rhys's rules for moving up a tier, the adherence questions per tier, and the switch. Only he sees it. */
export default async function Page() {
  const s = await requireCoach();
  const { settings, tiers } = await ladderSettings(s);
  const ends = tiers.length > 1 ? `, from ${tiers[0]!.name} up to ${tiers[tiers.length - 1]!.name}` : "";
  return (
    <>
      <PageHead back={BACK_TO_SETUP} eyebrow={SETUP} title="Moving up"
        sub={`Your tiers are one ladder, in the order they're in on Questions & habits${ends}. People earn the next one. Clients never see these rules.`} />
      <section className="lv-sec"><LadderSettingsEditor initial={settings} tiers={tiers} /></section>
    </>
  );
}
