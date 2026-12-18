"use client";

import { useLayoutEffect } from "react";
import { applyAccent, cachePalette, currentAccent } from "@/lib/theme";

// The server has the saved palette in live mode. In demo mode it only exists locally.
export function PalettePreview() {
  useLayoutEffect(() => {
    const accent = currentAccent();
    applyAccent(accent);
    // Backfill colours saved before first-paint caching was introduced.
    cachePalette(accent);
  }, []);
  return null;
}
