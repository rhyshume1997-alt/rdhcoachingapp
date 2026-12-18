"use client";

import "./coach.css";
import "./setup.css";
import "./automations.css";
import "./goals.css";
import { CoachRail } from "./CoachRail";

type Status = "works now" | "Phase 1" | "Phase 2" | "not advised";

const ITEMS: { name: string; what: string; status: Status; cost: string; note?: string }[] = [
  { name: "Stripe", what: "Monthly payments by card or Direct Debit, payment links per tier, the customer portal for card and bank changes, and the bring-a-friend codes.", status: "Phase 1", cost: "Cards 1.5% + 20p, Direct Debit 1% (20p to £4). Stripe Billing may add a small percentage for subscriptions." },
  { name: "YouTube, Vimeo, Loom", what: "Paste your own video links into demos, the library, onboarding and welcome videos. They play on tap, YouTube in privacy mode.", status: "works now", cost: "Free" },
  { name: "WhatsApp (click to chat)", what: "A \"Message Rhys on WhatsApp\" button that opens a chat with you.", status: "works now", cost: "Free" },
  { name: "Your calendar (Google or Apple)", what: "Bookings appear in your calendar, and busy times there block slots in the app.", status: "Phase 1", cost: "Free" },
  { name: "Calendly", what: "Only if you'd rather keep using it. The built-in booker already does free and taken slots, greying out and limits a week.", status: "Phase 1", cost: "Your Calendly plan" },
  { name: "Mailchimp", what: "New clients tagged in your list, ex-clients moved to a different tag. Nothing health-related is sent.", status: "Phase 1", cost: "Your Mailchimp plan" },
  { name: "Zapier or webhooks", what: "Send events (new client, check-in in, notice given) to your own tools.", status: "Phase 2", cost: "Your Zapier plan" },
  { name: "Apple Health and Health Connect", what: "Read steps on request in the phone builds. Browser users can import daily totals from a CSV.", status: "Phase 2", cost: "Phone builds in testing" },
  { name: "Apple Watch, Garmin and Oura", what: "Share steps through the phone’s health app. Direct vendor connections and automatic background sync are separate work.", status: "Phase 2", cost: "Compatible device required" },
  { name: "WhatsApp Business messages", what: "Reminders sent by WhatsApp. Paid per message, needs Meta approval and opt-in, and health details can't go through it. Push and email do the same job for free.", status: "not advised", cost: "Per message, from Meta" },
];

/** What can plug in, and honestly when. No "connect" buttons until there's something real behind them. */
export function CoachIntegrations() {
  return (
    <div className="cw cs au cg">
      <CoachRail current="integrations" />
      <main className="main">
        <div className="mh">
          <div>
            <div className="label">Business</div>
            <h1 className="d-xl" style={{ margin: "8px 0 0" }}>Connections</h1>
            <div className="sub">What the app can plug into, and when. Nothing here is switched on in the prototype.</div>
          </div>
        </div>
        <div className="au-cols">
          <ul className="au-list" style={{ marginTop: 18 }}>
            {ITEMS.map((i) => (
              <li key={i.name} className="au-row">
                <div className="cg-goal" style={{ border: 0, padding: 0 }}>
                  <div className="h"><b>{i.name}</b><span className="au-tag">{i.status === "works now" ? "Works now" : i.status === "not advised" ? "Not advised" : i.status}</span></div>
                  <div className="t-s">{i.what}</div>
                  <div className="t-xs dim">{i.cost}</div>
                </div>
              </li>
            ))}
          </ul>
          <aside className="au-side">
            <section className="au-box" aria-label="Rules">
              <div className="label">The rules for anything new</div>
              <ul className="au-rules">
                <li>Keys live on the server, never in the app.</li>
                <li>No health data, bodyweight or photos leave the app without the client choosing to share.</li>
                <li>Nothing that costs money gets switched on without you saying so.</li>
                <li>No MyFitnessPal, and no copied exercise libraries.</li>
              </ul>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
