"use client";

import { ClientShell, ProtoBar } from "./ClientShell";
import "./extras.css";
import "./reminders.css";
import "./from-rhys.css";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { whatsAppLink } from "@/domain/business/billing";
import * as F from "@/prototype/fixtures";
import { useBusiness } from "@/prototype/business-store";
import { BackLink } from "@/components/ui/BackLink";

/**
 * Getting hold of Rhys. WhatsApp is a plain click-to-chat link (free, nothing connected).
 * Health details and photos go in the check-in, not WhatsApp.
 */
export function MessagePage() {
  const [b, , hydrated] = useBusiness();
  const wa = hydrated && b.whatsappOn ? whatsAppLink(b.whatsapp, F.client.firstName) : null;
  return (
    <ClientShell active="coach">
      <ProtoBar items={[{ href: "/client/more", label: "← More" }, { href: "/coach/business", label: "Rhys sets the number →" }]} />
      <BackLink href="/client/more" label="More" />
      <header className="app-top">
        <Wordmark height={20} />
        <div className="right"><ThemeToggle compact /></div>
      </header>
      <section className="section" style={{ paddingBottom: 14 }}>
        <div className="label accent">With Rhys</div>
        <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Message Rhys</h1>
      </section>
      <section className="section" aria-label="WhatsApp">
        {wa ? (
          <>
            <a className="btn btn-accent btn-lg" style={{ width: "100%", textDecoration: "none" }} href={wa} target="_blank" rel="noopener noreferrer">Message Rhys on WhatsApp</a>
            <p className="t-s muted" style={{ margin: "10px 0 0" }}>Opens WhatsApp with a quick hello already typed.</p>
          </>
        ) : <p className="fr-empty">Rhys hasn&apos;t switched WhatsApp on.</p>}
      </section>
      <div className="sec-gap" />
      <section className="section" aria-label="What goes where">
        <div className="sec-head"><span className="label">What goes where</span></div>
        <ul className="xx-list">
          <li><div><div className="t">Quick questions</div><div className="s">WhatsApp is fine.</div></div></li>
          <li><div><div className="t">Weight, photos, how you&apos;re feeling</div><div className="s">Put them in your check-in. It&apos;s private and stays in the app.</div></div></li>
          <li><div><div className="t">Messages in the app</div><div className="s">Coming when the app goes live.</div></div></li>
        </ul>
      </section>
      <div className="sec-gap" />
    </ClientShell>
  );
}
