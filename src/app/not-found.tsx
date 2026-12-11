import Link from "next/link";
import { Wordmark } from "@/components/brand/Wordmark";

/** Any page that isn't there: say so plainly and give a way back, never a dead end. */
export default function NotFound() {
  return (
    <main className="oops">
      <Wordmark height={26} />
      <div className="label">Not here</div>
      <h1 className="d-l">That page isn&apos;t here</h1>
      <p className="t-s muted">The link may be old, or the page has moved.</p>
      <Link href="/" className="btn btn-accent" data-back="">Back to the start</Link>
    </main>
  );
}
