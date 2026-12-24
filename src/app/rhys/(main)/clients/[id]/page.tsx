import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckinView } from "@/components/live/CheckinView";
import { ClientQuestions } from "@/components/live/ClientQuestions";
import { OffPlanSection } from "@/components/live/OffPlanRhys";
import { DailyAnswersSection } from "@/components/live/DailyAnswersRhys";
import { LadderSection } from "@/components/live/LadderRhys";
import { PaymentsSection } from "@/components/live/PaymentsClientSection";
import { AccessPanel, ClientSettings, TargetsForm } from "@/components/live/RhysForms";
import { WinBox } from "@/components/live/LiveUpdates";
import { CoachWeek } from "@/components/live/CoachWeek";
import { RevealClientSection } from "@/components/live/RevealClientSection";
import { coachFortnight } from "@/server/live/coach-fortnight";
import { goalLine } from "@/components/coach/goal-text";
import { chunkText, summariseSets } from "@/domain/training/log-summary";
import { fmtDate } from "@/lib/dates";
import { winsFor } from "@/server/live/from-rhys";
import { goalsForOverview } from "@/server/live/goals";
import { canEmailSignIn, requireCoach } from "@/server/auth";
import { together } from "@/server/db";
import { checkinReview } from "@/server/live/review";
import { getClient, listCheckins, listSessions, programmeSummary, tierOptions, loadTargets } from "@/server/live/coach";
import { TargetDraft } from "@/components/live/Templates";
import { targetsOrigin } from "@/server/live/templates";
import { autoSentTo } from "@/server/live/auto-messages";
import { foodSoFar } from "@/server/live/client";

export const metadata = { title: "Client" };

const Chevron = () => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** Sessions drawn in full; the rest of the 15 open from "Show all". */
const SHOWN = 3;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ invite?: string }> }) {
  const s = await requireCoach();
  const { id } = await params;
  const invite = (await searchParams).invite;
  const c = await getClient(s, id);
  if (!c) notFound();
  const [tiers, prog, targets, checkins, sessions, wins, goals, tOrigin, soFar, auto, week] = await together(s, () => Promise.all([
    tierOptions(s), programmeSummary(s, id), loadTargets(s, id), listCheckins(s, { clientId: id, limit: 12 }), listSessions(s, id, 15), winsFor(s, id), goalsForOverview(s, id), targetsOrigin(s, id), foodSoFar(s, id), autoSentTo(s, id), c.joined ? coachFortnight(s,id) : null,
  ]));
  const waiting = checkins.filter((k) => k.reply == null && !k.reviewedAt).length;

  const review = checkins[0] && !checkins[0].reviewedAt && checkins[0].reply == null ? await checkinReview(s, checkins[0].id) : null;
  const proposed = goals.filter((g) => g.status === "proposed").length;
  const agreed = goals.filter((g) => g.status !== "proposed");
  const session = (x: (typeof sessions)[number]) => {
    const lines = summariseSets(x.sets);
    return (
      <div key={x.id} id={`session-${x.id}`} className="lv-session">
        <div className="ck-h">
          <b>{x.title}</b>
          <span className="t-xs dim">{fmtDate(x.startedAt, "time")}{x.status === "active" ? ", in progress" : x.status === "abandoned" ? ", stopped" : ""}{x.minutes ? `, fitted to ${x.minutes} min` : ""}</span>
        </div>
        {lines.length > 0 ? (
          <table className="lv-tab lv-log" style={{ marginTop: 6 }}>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.exercise}{l.swappedFrom ? <span className="t-xs dim" style={{ fontWeight: 400 }}> (swapped from {l.swappedFrom})</span> : null}</td>
                  <td className="lv-sets">
                    {l.chunks.map((ch, j) => (
                      <span key={j}>
                        {j > 0 && <span className="sep">,</span>}
                        {chunkText(ch).split(", ").map((part, k) => <span key={k} data-set>{k > 0 ? ", " : ""}{part}</span>)}
                        {ch.rir.some((r) => r != null) && <span className="rir">RIR {ch.rir.map((r) => r ?? "–").join(", ")}</span>}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="t-xs dim" style={{ margin: "6px 0 0" }}>No sets logged yet.</p>}
        {x.notes && <p className="lv-msg" style={{ whiteSpace: "pre-wrap" }}>Note: {x.notes}</p>}
      </div>
    );
  };

  const access = (
    <section className="lv-sec" aria-label="Access" id="access"><h2 className="d-s">Access</h2>
      {invite === "emailed" && <p className="lv-msg ok" role="status" style={{ marginTop: 0 }}>Invite emailed to {c.email || c.name}. It works once, for 7 days.</p>}
      {invite === "failed" && <p className="lv-msg err" role="alert" style={{ marginTop: 0 }}>The invite email didn&apos;t go. Make a link below and send it yourself, or try the email again.</p>}
      <AccessPanel id={c.id} joined={c.joined} name={c.name} inviteLive={c.inviteLive} inviteExpires={c.inviteExpires} canEmail={canEmailSignIn()} email={c.email ?? ""} />
    </section>
  );
  return (
    <div className="cl-page">
      <RevealClientSection />
      {!c.joined && access}
      {waiting > 0 && <a href={`/rhys/check-ins?id=${checkins[0]!.id}`} className="review-next">
        <span>{waiting===1?"Check-in waiting":waiting+" check-ins waiting"}<small>Sent {fmtDate(checkins[0]!.submittedAt,"day")}</small></span>
        <span className="btn btn-accent">Review</span>
      </a>}
      {week && <><CoachWeek stats={week} />
        <Link className="coach-trend-link" href={`/rhys/clients/${id}/trends`}>Explore trends and check-ins</Link></>}
      <div className="review-list">
      <details className="review-fold"><summary>Check-ins<small>{waiting ? waiting+" waiting" : checkins.length ? "Last sent "+fmtDate(checkins[0]!.submittedAt) : "None yet"}</small></summary>
      <section className="lv-sec" aria-label="Check-ins" id="checkins">
        <h2 className="d-s">{waiting ? "Check-in to reply to" : "Check-ins"}</h2>
        <Link className="lv-link" href={`/rhys/check-ins?history=1&client=${id}`}>Check-in history</Link>
        {checkins.length === 0 && <p className="sub">None yet.</p>}
        {checkins.slice(0, 1).map((k) => <CheckinView key={k.id} c={k} review={review} />)}
        {checkins.length > 1 && <div className="lv-list-top" style={{ marginTop: 6 }}>{checkins.slice(1).map((k) => <CheckinView key={k.id} c={k} folded />)}</div>}
      </section>
      </details>
      <details className="review-fold"><summary>Training log<small>{sessions[0] ? fmtDate(sessions[0].startedAt)+", "+sessions[0].title : "No sessions yet"}</small></summary>
      <section className="lv-sec" aria-label="Training log" id="training">
        <h2 className="d-s">Training log</h2>
        {sessions.length === 0 && <p className="sub">No sessions yet.</p>}
        {sessions.slice(0, SHOWN).map(session)}
        {sessions.length > SHOWN && (
          <details className="lv-disc">
            <summary><Chevron />Show all ({sessions.length - SHOWN} more)</summary>
            {sessions.slice(SHOWN).map(session)}
          </details>
        )}
      </section>
      </details>
      <details className="review-fold review-optional"><summary>Daily answers and changes</summary>
      <div id="daily"><DailyAnswersSection coach={{ userId: s.userId, role: "coach" }} clientId={c.id} name={c.name} /></div>
      <div id="off-plan"><OffPlanSection coach={{ userId: s.userId, role: "coach" }} clientId={c.id} name={c.name} /></div>
      </details>
      <details className="review-fold"><summary>Food and targets<small>{soFar ? "Today, "+soFar.kcal.toLocaleString("en-GB")+" kcal, "+soFar.proteinG+" g protein" : "No food logged today"}</small></summary>
      <section className="lv-sec" aria-label="Food targets" id="food">
        <h2 className="d-s">Food targets</h2>
        <TargetDraft clientId={c.id} name={c.name} draft={tOrigin?.draft ?? null} />
        <div className="lv-card" style={{ maxWidth: 640 }}>
          {targets && <p className="t-xs dim" style={{ marginTop: 0 }}>Version {targets.version}, since {fmtDate(targets.since)}.{tOrigin?.published && <> {tOrigin.published.source.templateName}, v{tOrigin.published.source.version}{tOrigin.published.edited ? ", changed since" : ""}.</>}</p>}
          <p className="lv-msg num" style={{ marginTop: 0 }} data-testid="food-so-far">
            {soFar ? <>Today so far: {soFar.kcal.toLocaleString("en-GB")} kcal, {soFar.proteinG}g protein, {soFar.carbsG}g carbs, {soFar.fatG}g fat{soFar.entries ? `, ${soFar.entries} ${soFar.entries === 1 ? "entry" : "entries"}` : ""}.</> : "Nothing logged today yet."}
          </p>
          {/* publishing a draft from a template starts the form afresh with the new numbers */}
          <TargetsForm key={tOrigin?.draft ? "with-draft" : "live"} id={c.id} initial={targets?.targets ?? null} />
        </div>
      </section>
      </details>
      <details className="review-fold"><summary>Programme and goals<small>{proposed ? proposed+" goals to review" : prog?.name || "View plan"}</small></summary>
      <section className="lv-sec" aria-label="Programme" id="programme">
        <h2 className="d-s">Programme</h2>
        <div className="lv-card">
          {prog?.publishedAt ? (
            <p className="lv-msg" style={{ margin: 0 }}><b>{prog.name}</b>, version {prog.version}, published {fmtDate(prog.publishedAt)}, {prog.titles.join(", ")}</p>
          ) : <p className="lv-msg" style={{ margin: 0 }}>Nothing published yet. Write it on the Programme tab.</p>}
          {prog?.draft && <p className="lv-msg" style={{ marginBottom: 0 }}>There&apos;s an unpublished draft.</p>}
        </div>
      </section>

      <section className="lv-sec" aria-label="Goals" id="goals">
        <h2 className="d-s">Goals</h2>
        <p className="lv-msg" style={{ margin: 0 }}>
          {agreed.length ? agreed.map(goalLine).join("; ") : "No goals yet."}
          {proposed > 0 && <>, <Link className="lv-link" href="/rhys/goals">{proposed} waiting for a yes</Link></>}
          {", "}<Link className="lv-link" href={`/rhys/goals?client=${c.id}#set-goal`}>Set a goal</Link>
        </p>
      </section>
      </details>
      <details className="review-fold"><summary>Automatic messages<small>{auto[0] ? "Last sent "+fmtDate(auto[0].at) : "None sent yet"}</small></summary>
      <section className="lv-sec" aria-label="Sent automatically" id="automatic">
        <h2 className="d-s">Sent automatically</h2>
        {auto.length === 0 && <p className="sub">Nothing&apos;s gone to {c.name} by itself.</p>}
        {auto.map((m) => <div className="read-row" key={m.id}><span>{m.body}<small>{fmtDate(m.at, "time")}, {m.channel === "push" ? "phone and app" : m.channel === "email" ? "email and app" : "in the app"}{m.read ? ", opened" : ""}</small></span></div>)}
        <Link className="lv-link" href="/rhys/automations">Change the words</Link>
      </section>
      </details>
      <details className="review-fold"><summary>Send a win</summary>
      <section className="lv-sec" aria-label="Send a win" id="win"><h2 className="d-s">Send a win</h2><WinBox clientId={c.id} name={c.name} wins={wins} /></section>
      </details>
      <details className="review-fold"><summary>Manage client<small>Settings, questions, payments and access</small></summary>
        {c.email && <p className="dim" style={{overflowWrap:"anywhere"}}>{c.email}</p>}
      <LadderSection coach={{ userId: s.userId, role: "coach" }} clientId={c.id} name={c.name} />

      <PaymentsSection coach={{ userId: s.userId, role: "coach" }} clientId={c.id} />

      <div id="questions"><ClientQuestions clientId={c.id} name={c.name} /></div>
      <section className="lv-sec" aria-label="Settings" id="settings"><h2 className="d-s">Settings</h2><ClientSettings id={c.id} name={c.fullName} tierId={c.tierId} status={c.status} tiers={tiers} joined={c.joined} /></section>
      {c.joined && access}
      </details>
      </div>
    </div>
  );
}
