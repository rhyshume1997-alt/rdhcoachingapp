"use client";

import Link from "next/link";
import { ClientShell } from "./ClientShell";
import { CheckInForm } from "./CheckIn";
import "./checkin.css";
import { planForClient } from "@/domain/coaching/plans";
import { DEMO_OWNER } from "@/prototype/demo";
import * as F from "@/prototype/fixtures";
import { DEMO_WEEK } from "@/prototype/coach-setup";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";

/** The demo check-in: synthetic Jamie, with the questions published in this browser's demo setup. */
export function CheckIn() {
  const [setup, , hydrated] = useCoachSetup();
  const plan = hydrated ? planForClient(setup, DEMO_CLIENT_ID) : null;
  if (!hydrated) return <ClientShell active="today" hideTabs><div /></ClientShell>;
  if (!plan?.checkin) {
    return (
      <ClientShell active="today" hideTabs>
        <div className="ci ci-done">
          <h1 className="d-l" style={{ margin: "0 0 10px" }}>No check-in yet</h1>
          <p className="t-s muted">Rhys hasn&apos;t set your check-in yet. It&apos;ll show up here when it&apos;s ready.</p>
          <Link href="/client" className="btn btn-line btn-lg btn-block" style={{ textDecoration: "none", marginTop: 18 }}>Back to today</Link>
        </div>
      </ClientShell>
    );
  }
  return (
    <CheckInForm
      published={plan.checkin.body} version={plan.checkin.version} formId={`checkin:${plan.tier.id}`} ownerKey={DEMO_OWNER}
      dueOn={F.checkIn.dueDate} prefill={DEMO_WEEK} todayHref="/client" demo
    />
  );
}
