"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Accent, ThemeChoice } from "@/lib/accents";

/**
 * Where a colour or light/dark change is saved beyond this phone. The live layouts provide the
 * server action (user_pref, so it follows the person to another device); the demo provides
 * nothing and keeps to this phone's storage.
 */
export type PrefSave = (p: { accent?: Accent; theme?: ThemeChoice }) => Promise<{ ok: true } | { ok: false; error: string }>;

const Ctx = createContext<PrefSave | null>(null);

export function PrefSaverProvider({ save, children }: { save: PrefSave; children: ReactNode }) {
  return <Ctx.Provider value={save}>{children}</Ctx.Provider>;
}
export const usePrefSaver = () => useContext(Ctx);
