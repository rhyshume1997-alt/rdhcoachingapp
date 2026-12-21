import { RevealClientSection } from "@/components/live/RevealClientSection";
import { CheckinView } from "@/components/live/CheckinView";
import { CoachHeader } from "@/components/live/CoachIdentity";
import { requireCoach } from "@/server/auth";
import { listCheckins } from "@/server/live/coach";
import { checkinReviews, weekStrips } from "@/server/live/review";
import { listSnippets } from "@/server/live/snippets";
import { together } from "@/server/db";
import { AllReplied } from "@/components/live/Quiet";

export const metadata = { title: "Check-ins" };

const RECENT = 30;
/** "Their last 4 weeks" is worked out for this many waiting check-ins; the rest get it when they move up */
const REVIEWED = 15;

export default async function Page() {
  const s = await requireCoach();
  const [waiting, recent] = await together(s, () => Promise.all([listCheckins(s, { waitingOnly: true, limit: 100 }), listCheckins(s, { limit: RECENT + 100 })]));
  const replied = recent.filter((r) => r.reply != null).slice(0, RECENT);
  const lastReplyAt = replied.map((r) => r.repliedAt).filter((x): x is string => !!x).sort().at(-1) ?? null;
  const [reviews, strips, snippets] = await Promise.all([
    checkinReviews(s, waiting.slice(0, REVIEWED).map((r) => r.id)),
    weekStrips(s, waiting.map((r) => r.id)),
    listSnippets(s),
  ]);
  return (
    <>
      <RevealClientSection />
      <CoachHeader title="Check-ins" summary={waiting.length ? `${waiting.length} waiting for a reply.` : "Nothing waiting for a reply."} />
      {waiting.length > 1 && <p className="sub coach-keys">Send &amp; next (Ctrl + Enter) takes you to the next check-in.</p>}
      <section className="lv-sec" aria-label="Waiting">
        {waiting.length === 0 && <AllReplied lastReplyAt={lastReplyAt} />}
        {waiting.map((r) => <CheckinView key={r.id} c={r} showName folded={waiting.length>1} review={reviews.get(r.id)} strip={strips.get(r.id)} snippets={snippets} />)}
      </section>
      {replied.length > 0 && (
        <section className="lv-sec" aria-label="Replied">
          <h2 className="d-s">Replied</h2>
          <p className="t-xs dim" style={{ margin: "-6px 0 10px" }}>{replied.length === RECENT ? `The last ${RECENT}, newest first.` : "Newest first."} Click one to open it.</p>
          <div className="lv-list-top">{replied.map((r) => <CheckinView key={r.id} c={r} showName folded snippets={snippets} />)}</div>
        </section>
      )}
    </>
  );
}
