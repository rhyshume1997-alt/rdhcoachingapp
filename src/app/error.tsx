"use client";

import Link from "next/link";
import { Wordmark } from "@/components/brand/Wordmark";
import { Drawing } from "@/components/brand/Drawing";

/**
 * When a page fails to load: say so, offer to try again, and always a way back to the start.
 * Nothing about the error itself is shown (it could hold someone's data); the digest is enough for the logs.
 */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="oops">
      <Wordmark height={26} />
      <Drawing name="trainers" size={96} className="oops-drawing" />
      <div className="label">Didn&apos;t load</div>
      <h1 className="d-l">That didn&apos;t load</h1>
      <p className="t-s muted">Nothing you did. Check your signal and try again.</p>
      <div className="oops-acts">
        <button type="button" className="btn btn-accent" onClick={() => reset()}>Try again</button>
        <Link href="/" className="btn btn-line" data-back="">Back to the start</Link>
      </div>
    </main>
  );
}
