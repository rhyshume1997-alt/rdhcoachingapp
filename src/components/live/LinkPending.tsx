"use client";
import { useLinkStatus } from "next/link";

/**
 * Put inside a <Link>. While the next page is on its way the link dims (globals.css), so a tap
 * shows it's been heard and nobody taps again. A static change, nothing moves.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return <span hidden aria-hidden className="link-pending" data-pending={pending ? "" : undefined} />;
}
