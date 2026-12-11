import Link from "next/link";
import { I } from "@/components/client/icons";

/** On Today until the client sends Rhys's Initial Q&A. */
export function IntakeTodayRow() {
  return (
    <>
      <div className="sec-gap" />
      <section className="section" aria-label="Rhys's questions">
        <Link href="/app/questions" className="row" style={{ textDecoration: "none", borderTop: "1px solid var(--line)" }}>
          <span>
            <span className="rt" style={{ display: "block" }}>Answer Rhys&apos;s questions</span>
            <span className="rs" style={{ display: "block" }}>So Rhys knows where you&apos;re starting from. It saves as you go</span>
          </span>
          <I.chevron />
        </Link>
      </section>
    </>
  );
}
