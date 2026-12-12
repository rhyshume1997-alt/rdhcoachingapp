import { PageHead, SETUP } from "@/components/live/PageHead";
import { BACK_TO_SETUP } from "@/components/live/setup-pages";
import { ColourPicker } from "@/components/theme/ColourPicker";
import { requireCoach } from "@/server/auth";
import { myPref } from "@/server/live/prefs";
import { ShowMeRound } from "@/components/live/WalkthroughSettings";

export const metadata = { title: "Settings" };

/** Rhys's own settings. The colour and light/dark are his alone and follow him across devices. */
export default async function Page() {
  const s = await requireCoach();
  const pref = await myPref(s);
  return (
    <>
      <PageHead back={BACK_TO_SETUP} eyebrow={SETUP} title="Settings" sub="Just for you. Your clients pick their own." />
      <section className="lv-sec" aria-label="Colour and theme">
        <h2 className="d-s">Colour and theme</h2>
        <ColourPicker mode="settings" initial={pref} />
      </section>
      <section className="lv-sec" aria-label="Help">
        <h2 className="d-s">Help</h2>
        <p className="sub">A quick look at where everything is, the same as your first login.</p>
        <p style={{ marginTop: 12 }}><ShowMeRound /></p>
      </section>
    </>
  );
}
