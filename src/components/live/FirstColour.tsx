"use client";

import { useRouter } from "next/navigation";
import { ColourPicker } from "@/components/theme/ColourPicker";

/**
 * The one-time "Choose your colours" screen: for a client straight after joining (the first step of
 * /app/welcome, before anything of Rhys's), and for Rhys straight after setup (/rhys/colour).
 * Either button saves a row, so it isn't shown again.
 */
export function FirstColour({ then, where }: { then: "refresh" | string; where: string }) {
  const router = useRouter();
  return (
    <>
      <div>
        <div className="label">Before you start</div>
        <h1 className="d-xl">Pick your colour</h1>
      </div>
      <p>Keep Royal Purple &amp; Platinum, pick another template or mix your own colours.</p>
      <ColourPicker mode="first" where={where} onDone={() => (then === "refresh" ? router.refresh() : router.replace(then))} />
    </>
  );
}
