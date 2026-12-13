import { List, ListRow, PageHeader } from "@/components/client/ui/Ui";
import { ColourPicker } from "@/components/theme/ColourPicker";
import { ClientShell } from "@/components/client/ClientShell";
import { DeviceCode, SignOutButton } from "@/components/live/LiveAccount";
import { InstallApp } from "@/components/live/InstallApp";
import { PasskeyList } from "@/components/live/Passkeys";
import { FeedbackSwitches } from "@/components/client/game/FeedbackSwitches";
import { myPasskeys, requireClient } from "@/server/auth";
import { myPref } from "@/server/live/prefs";

export const metadata = { title: "Your account" };

export default async function Page() {
  const s = await requireClient();
  const [keys, pref] = await Promise.all([myPasskeys(), myPref({ userId: s.userId, role: "client" })]);
  return (
    <ClientShell active="more" live>
      <PageHeader back={{ href: "/app/more", label: "More" }} title="Your account" lede={`${s.name} · ${s.email}`} />
      <section className="section">
        <div className="sec-head"><h2 className="label" id="colour-theme" style={{ margin: 0 }}>Colour and theme</h2></div>
        <ColourPicker mode="settings" initial={pref} />
        <div className="sec-gap" />
        <div className="sec-head"><span className="label">Face ID or fingerprint</span></div>
        <p className="t-s muted">Sign in with your face, finger or screen lock instead of a code. Set it up on each phone, and in the home-screen app too.</p>
        <PasskeyList keys={keys} />
        <div className="sec-gap" />
        <div className="sec-head"><span className="label">Add the app to your home screen</span></div>
        <InstallApp codeBelow />
        <p className="t-s muted">On iPhone the home-screen app signs in separately, so get a code here and type it in there.</p>
        <DeviceCode />
        <div className="sec-gap" />
        <div className="sec-head"><span className="label">On this phone</span></div>
        <p className="t-s muted">Sounds, buzzes, movement and facts. These only change this phone.</p>
        <FeedbackSwitches />
        <div className="sec-gap" />
        <List>
          <ListRow href="/app/proof" title="What Rhys can use" sub="Your words and wins, and whether Rhys can share them" />
        </List>
        <div className="sec-gap" />
        <p className="t-xs dim">Rhys sees what you log here: training, check-ins, photos and food. Nobody else does. To get a copy of your data or have it deleted, ask Rhys.</p>
        <SignOutButton />
      </section>
    </ClientShell>
  );
}
