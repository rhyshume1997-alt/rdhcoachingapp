"use client";

import { ClientShell, ProtoBar } from "./ClientShell";
import "./extras.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { ColourPicker } from "@/components/theme/ColourPicker";
import { List, ListRow } from "./ui/Ui";
import { DEMO_MORE } from "./nav-items";
import { FeedbackSwitches } from "./game/FeedbackSwitches";

/** the demo's More list (the live app's is LIVE_MORE in nav-items.ts) */
export const MORE = DEMO_MORE;

const GROUPS = [
  { id: "coaching", label: "With Rhys" },
  { id: "you", label: "You" },
  { id: "account", label: "Account" },
] as const;

/** The More tab: everything that isn't one of the other four tabs, one tap away. */
export function MorePage() {
  return (
    <ClientShell active="more">
      <ProtoBar items={[{ href: "/client", label: "← Today" }]} />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <h1 className="d-xl" style={{ margin: 0 }}>More</h1>
      </section>
      {GROUPS.map((g) => (
        <section key={g.id} className="section" aria-label={g.label} style={{ paddingBottom: 18 }}>
          <div className="sec-head"><span className="label">{g.label}</span></div>
          <List>
            {g.id === "account" && <ListRow href="/client/devices" title="Connected devices" sub="Apple Watch, Garmin, Oura and Android" />}
            {g.id === "account" && <ListRow href="/client?tour=replay" title="Show me round again" sub="Practise using the app" />}
            {MORE.filter((m) => m.group === g.id).map((m) => (
              <ListRow key={m.href} href={m.href} icon={m.icon} title={m.title} sub={m.sub} />
            ))}
          </List>
        </section>
      ))}
      <section className="section" aria-label="Colour and theme" style={{ paddingBottom: 18 }}>
        <div className="sec-head"><span className="label">Colour and theme</span></div>
        {/* the demo keeps it on this phone only; the live app saves it to the account */}
        <ColourPicker mode="settings" />
      </section>
      <section className="section" aria-label="On this phone" style={{ paddingBottom: 18 }}>
        <div className="sec-head"><span className="label">On this phone</span></div>
        <p className="t-s muted">Sounds, buzzes, movement and facts. These only change this phone.</p>
        <FeedbackSwitches />
      </section>
      <div style={{ height: 24 }} />
    </ClientShell>
  );
}
