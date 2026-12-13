"use client";

import { useRouter } from "next/navigation";
import { hideInstallRow, useInstallState } from "./InstallApp";

/** Takes the row off Today for 30 days on this phone, and goes back there. */
export function InstallLater() {
  const router = useRouter();
  const { ctx, installed } = useInstallState();
  if (!ctx || installed || ctx.platform === "other") return null;
  return <button type="button" className="btn btn-ghost btn-lg btn-block" onClick={() => { hideInstallRow(); router.push("/app"); }}>Not now</button>;
}
