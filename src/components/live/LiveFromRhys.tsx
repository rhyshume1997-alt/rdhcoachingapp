"use client";

import { useState } from "react";
import { FromRhysView } from "@/components/client/FromRhysView";
import type { ClientFromRhys } from "@/server/live/from-rhys";
import { markReadAction } from "@/server/actions/client";

/**
 * Opens a PDF from the server as a blob in the phone's own viewer, never as a page on this site.
 * The tab is opened inside the tap (or Safari blocks it), then pointed at the blob.
 */
async function openPdf(id: string, w: Window | null): Promise<boolean> {
  try {
    const r = await fetch(`/api/files/${id}`, { credentials: "same-origin" });
    if (!r.ok) throw new Error(String(r.status));
    const url = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: "application/pdf" }));
    if (w) w.location.href = url; else window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  } catch {
    w?.close();
    return false;
  }
}

export function LiveFromRhys({ data, open }: { data: ClientFromRhys; open?: string }) {
  const [read, setRead] = useState(data.read);
  return (
    <FromRhysView
      announcements={data.announcements} files={data.files} wins={data.wins} read={read} hydrated live initialOpen={open}
      onSeen={(s) => {
        setRead((r) => [...new Set([...r, ...s.announcements, ...s.wins])]);
        if (s.announcements.length) void markReadAction("announcement", s.announcements);
        if (s.wins.length) void markReadAction("win", s.wins);
      }}
      openFile={(f, w) => openPdf(f.id, w)}
    />
  );
}
