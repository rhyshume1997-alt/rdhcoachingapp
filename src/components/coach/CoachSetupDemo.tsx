"use client";

import { CoachSetup } from "./CoachSetup";
import * as F from "@/prototype/fixtures";
import { resetSetup, useCoachSetup } from "@/prototype/setup-store";

/** The demo setup page: Rhys's tiers, questions and habits kept in this browser only. */
export function CoachSetupDemo() {
  const store = useCoachSetup();
  return <CoachSetup demo={{ store, nameOf: (id) => F.coachClients.find((c) => c.id === id)?.name ?? id, reset: resetSetup }} />;
}
