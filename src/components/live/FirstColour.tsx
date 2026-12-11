"use client";

import { useRouter } from "next/navigation";
import { ColourPicker } from "@/components/theme/ColourPicker";

/**
 * The one-time "Pick your colour" screen: for a client straight after joining (the first step of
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
      <p>It&apos;s the colour of your buttons and the things you&apos;ve earned. Pick one you like, or keep the blue.</p>
      <ColourPicker mode="first" where={where} onDone={() => (then === "refresh" ? router.refresh() : router.replace(then))} />
    </>
  );
}
