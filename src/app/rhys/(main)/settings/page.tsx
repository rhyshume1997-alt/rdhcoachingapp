import { PageHead, SETUP } from "@/components/live/PageHead";
import { ColourPicker } from "@/components/theme/ColourPicker";
import { requireCoach } from "@/server/auth";
import { myPref } from "@/server/live/prefs";

export const metadata = { title: "Settings" };

/** Rhys's own settings. The colour and light/dark are his alone and follow him across devices. */
export default async function Page() {
  const s = await requireCoach();
  const pref = await myPref(s);
  return (
    <>
      <PageHead eyebrow={SETUP} title="Settings" sub="Just for you. Your clients pick their own." />
      <section className="lv-sec" aria-label="Colour and theme">
        <h2 className="d-s">Colour and theme</h2>
        <ColourPicker mode="settings" initial={pref} />
      </section>
    </>
  );
}
