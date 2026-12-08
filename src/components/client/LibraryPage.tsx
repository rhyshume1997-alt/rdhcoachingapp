"use client";

import { ProtoBar } from "./ClientShell";
import { LibraryView } from "./LibraryView";
import { contentForClient } from "@/domain/content/library";
import { useContent } from "@/prototype/content-store";
import { DEMO_CLIENT_ID, useCoachSetup } from "@/prototype/setup-store";

/** The demo library: the shared view, filtered to the demo client's tier in this browser. */
export function LibraryPage() {
  const [c, , hydrated] = useContent();
  const [setup] = useCoachSetup();
  return (
    <LibraryView
      items={hydrated ? contentForClient(c.items, setup.clientTier[DEMO_CLIENT_ID]) : []} hydrated={hydrated}
      protoBar={<ProtoBar items={[{ href: "/client/more", label: "← More" }, { href: "/coach/content", label: "Rhys's side →" }]} />}
    />
  );
}
