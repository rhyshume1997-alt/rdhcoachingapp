"use client";
import { readDraft, writeDraft } from "@/lib/drafts";
import { draftOf, EMPTY_FOCUS, FocusComposer, readFocus, type FocusDraft, type ReplyFocusProps } from "./FocusComposer";
import { VoiceRecorder } from "./VoiceNote";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { SubmitButton, useActionPhase, useSubmitState } from "@/components/feedback/Submit";
import { useConfirm } from "@/components/ui/Confirm";
import Link from "next/link";
import {useRouter} from "next/navigation";
import { keepForm } from "./keep-form";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { markTap } from "@/lib/motion/caused";
import { fmtDate } from "@/lib/dates";
import { codeAction, createClientAction, deleteSnippetAction, inviteAction, replyAction, saveSnippetAction, saveTargetsAction, signOutClientAction, updateClientAction } from "@/server/actions/coach";
import { insertAt, snippetProblem, SNIPPET_TITLE_MAX, type Snippet } from "@/domain/coaching/review";
import type { ClientStatus, Targets } from "@/server/live/coach";
import type { PhotoSet, ReplyAttach } from "@/server/live/review";
import { parseLoomUrl } from "@/domain/coaching/loom";
import { LoomField } from "./LoomField";

export interface AttachOptions { thisId: string; charts: { id: string; label: string; weight?: boolean }[]; photoSets: PhotoSet[] }

/** fired on the page when a reply goes, so the other reply boxes can recheck whether one is still waiting after them */
const REPLIED = "rdh:replied";

const slotWord = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Tick boxes under the reply: their numbers, charts Rhys picks, and a then-and-now photo pair. */
function AttachPicker({ o, value, onChange }: { o: AttachOptions; value: ReplyAttach; onChange: (v: ReplyAttach) => void }) {
  const slots = [...new Set(o.photoSets.flatMap((p) => p.photos.map((x) => x.slot)))];
  const photos = value.photos ?? null;
  const withSlot = (slot: string) => o.photoSets.filter((p) => p.photos.some((x) => x.slot === slot));
  const pairFor = (slot: string) => {
    const sets = withSlot(slot);
    const now = sets.find((p) => p.checkinId === o.thisId) ?? sets[sets.length - 1];
    const first = sets[0];
    return [...new Set([first?.checkinId, now?.checkinId].filter((x): x is string => !!x))];
  };
  const charts = value.charts ?? [];
  const chartsOn = value.charts !== undefined;
  const label = (p: PhotoSet) => `${fmtDate(p.dueOn, "year")}${p.checkinId === o.thisId ? " (this one)" : ""}`;
  return (
    <div>
      <div className="rv-attach" role="group" aria-label="Attach">
        <label><input type="checkbox" checked={!!value.numbers} onChange={(e) => onChange({ ...value, numbers: e.target.checked })} />Add their numbers</label>
        {o.charts.length > 0 && (
          <label><input type="checkbox" checked={chartsOn} onChange={(e) => onChange({ ...value, charts: e.target.checked ? [(o.charts.find((c) => !c.weight) ?? o.charts[0]!).id] : undefined })} />Add a chart</label>
        )}
        {slots.length > 0 && (
          <label><input type="checkbox" checked={!!photos} onChange={(e) => onChange({ ...value, photos: e.target.checked ? { slot: slots[0]!, checkinIds: pairFor(slots[0]!) } : null })} />Add photos</label>
        )}
      </div>
      {chartsOn && (
        <fieldset className="rv-pick lv-picks" aria-label="Charts to add">
          {o.charts.map((c) => (
            <label key={c.id} className="lv-pick"><input type="checkbox" checked={charts.includes(c.id)}
              onChange={(e) => onChange({ ...value, charts: e.target.checked ? [...charts, c.id] : charts.filter((x) => x !== c.id) })} />{c.label}</label>
          ))}
        </fieldset>
      )}
      {photos && (
        <div className="rv-pick">
          <label>Photo <select aria-label="Photo" value={photos.slot} onChange={(e) => onChange({ ...value, photos: { slot: e.target.value, checkinIds: pairFor(e.target.value) } })}>
            {slots.map((x) => <option key={x} value={x}>{slotWord(x)}</option>)}
          </select></label>
          {withSlot(photos.slot).length > 1 && (["Then", "Now"] as const).map((w, i) => (
            <label key={w}>{w} <select aria-label={`${w} photo from`} value={photos.checkinIds[i] ?? ""} onChange={(e) => {
              const ids = [...photos.checkinIds]; ids[i] = e.target.value;
              onChange({ ...value, photos: { ...photos, checkinIds: ids } });
            }}>{withSlot(photos.slot).map((p) => <option key={p.checkinId} value={p.checkinId}>{label(p)}</option>)}</select></label>
          ))}
        </div>
      )}
    </div>
  );
}

/** One submit: the client's added and, when email's set up and the box is ticked, their invite goes straight out. */
export function AddClient({ tiers, canEmail = false }: { tiers: { id: string; name: string }[]; canEmail?: boolean }) {
  const [s, act, pending] = useActionState(createClientAction, {});
  const phase = useActionPhase(pending, s);
  const [mail, setMail] = useState(true);
  return (
    <form onSubmit={keepForm(act)} className="lv-card lv-narrow lv-panel" aria-label="Add a client">
      <div className="lv-fields">
        <label>First name<input name="name" required maxLength={60} autoComplete="off" autoFocus /></label>
        <label>Email<input name="email" type="email" required autoComplete="off" /></label>
        <label>Tier<select name="tierId" defaultValue={tiers[0]?.id}>{tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      </div>
      {canEmail && (
        <label className="lv-check" style={{ marginTop: 12 }}>
          <input type="checkbox" name="emailInvite" value="1" checked={mail} onChange={(e) => setMail(e.target.checked)} />Email the invite now
        </label>
      )}
      <div className="lv-acts" style={{ marginTop: 12 }}>
        <SubmitButton phase={phase} busyLabel={canEmail && mail ? "Adding and emailing…" : "Adding…"} doneLabel="Added">Add client</SubmitButton>
        <Link className="btn btn-ghost" href="/rhys/clients">Cancel</Link>
      </div>
      {s.error && <p className="lv-msg err">{s.error}</p>}
    </form>
  );
}

/** Invite link or sign-in code, depending on whether they've joined. Send it on WhatsApp yourself. */
export function AccessPanel({ id, joined, name, inviteLive, inviteExpires, canEmail = false, email = "" }: { id: string; joined: boolean; name: string; inviteLive: boolean; inviteExpires: string | null; canEmail?: boolean; email?: string }) {
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const [out, setOut] = useState<{ link?: string; emailed?: boolean; emailError?: string; code?: string; error?: string; signedOut?: boolean }>({});
  const toast = useToast();
  // the tick only once it's really on the clipboard; if the browser says no, say so
  const copy = (t: string) => {
    emit("selection");
    Promise.resolve(navigator.clipboard?.writeText(t)).then(
      () => toast({ title: "Link copied", body: "Paste it into WhatsApp for them." }),
      () => toast({ title: "Couldn't copy", body: "Press and hold the link to copy it.", tone: "problem" }),
    );
  };
  return (
    <div className="lv-card">
      {!joined ? (
        <>
          <p className="lv-msg" style={{ marginTop: 0 }}>{inviteLive ? `There's a live invite link (runs out ${fmtDate(inviteExpires, "day")}). Making a new one stops the old one working.` : `${name} hasn't got a working invite link yet.`}</p>
          <div className="lv-acts">
            {canEmail && <button className="btn btn-accent" disabled={pending} onClick={() => start(async () => { const r = await inviteAction(id, true); if (r.emailed) emit("success"); setOut(r); })}>{inviteLive ? `Email a new link to ${name}` : `Email the invite to ${name}`}</button>}
            <button className={canEmail ? "btn btn-line" : "btn btn-accent"} disabled={pending} onClick={() => start(async () => setOut(await inviteAction(id)))}>{inviteLive ? "Make a new invite link" : "Make invite link"}</button>
          </div>
          {out.emailed && <p className="lv-msg ok">Sent to {email || name}. It works once, for 7 days. The link&apos;s below too if they can&apos;t find it.</p>}
          {out.emailError && <p className="lv-msg err">{out.emailError}</p>}
          {out.link && (
            <>
              {!out.emailed && <p className="lv-msg">Send this to {name} yourself (WhatsApp is fine). It works once, for 7 days.</p>}
              <div className="lv-copy">{out.link}</div>
              <div className="lv-acts" style={{ marginTop: 8 }}>
                <button className="btn btn-line" onClick={() => copy(out.link!)}>Copy link</button>
                <a className="btn btn-line" href={`https://wa.me/?text=${encodeURIComponent(`Here's your link to the RDH app: ${out.link}`)}`} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <p className="lv-msg" style={{ marginTop: 0 }}>New phone, or signing in on the home-screen app? Make a sign-in code. It works once, for 24 hours.</p>
          <div className="lv-acts">
            <button className="btn btn-line" disabled={pending} onClick={() => start(async () => setOut(await codeAction(id)))}>Make sign-in code</button>
            <button className="btn btn-ghost" disabled={pending} onClick={() => start(async () => { await signOutClientAction(id); setOut({ signedOut: true }); })}>Sign them out everywhere</button>
          </div>
          {out.code && <div className="lv-copy" style={{ fontSize: 22, marginTop: 10, display: "inline-block" }}>{out.code}</div>}
          {out.signedOut && <p className="lv-msg ok">Signed out on every phone.</p>}
        </>
      )}
      {out.error && <p className="lv-msg err">{out.error}</p>}
    </div>
  );
}

export function ClientSettings({ id, name = "them", tierId, status, tiers, joined }: { id: string; name?: string; tierId: string | null; status: ClientStatus; tiers: { id: string; name: string }[]; joined: boolean }) {
  const [pending, start] = useSafeTransition();
  const [ask, confirmNode] = useConfirm();
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string }>({});
  const run = async (patch: Parameters<typeof updateClientAction>[1], archiving = false) => {
    if (archiving && !(await ask({ title: `Archive ${name}?`, body: <><p>{name === "them" ? "They're" : `${name}'s`} signed out and can&apos;t sign back in. Their data is kept for a year.</p><p>You&apos;ll find them under Past clients.</p></>, yes: `Archive ${name}`, no: "Keep them" }))) return;
    start(async () => { const r = await updateClientAction(id, patch); setMsg(r.ok ? { ok: true } : { error: r.error }); });
  };
  return (
    <div className="lv-fields tight">
      {confirmNode}
      <label>Tier
        <select value={tierId ?? ""} disabled={pending} onChange={(e) => void run({ tierId: e.target.value })}>
          {!tierId && <option value="">Pick a tier</option>}
          {tiers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <label>Status
        <select value={status} disabled={pending} onChange={(e) => void run({ status: e.target.value as ClientStatus }, e.target.value === "archived")}>
          {!joined && <option value="invited">Invited</option>}
          {joined && <option value="active">Active</option>}
          <option value="paused">Paused</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      {msg.error && <p className="lv-msg err">{msg.error}</p>}
      {msg.ok && <p className="lv-msg ok">Saved.</p>}
    </div>
  );
}

const DAY_ROWS = [["training", "Training day"], ["rest", "Rest day"]] as const;
const FIELDS = [["daysPerWeek", "days a week"], ["proteinG", "protein, grams"], ["carbsG", "carbs, grams"], ["fatG", "fat, grams"]] as const;

/** One row per day type: days a week, protein, carbs, fat, and the kcal that makes. */
export function TargetsForm({ id, initial }: { id: string; initial: Targets | null }) {
  const [t, setT] = useState<Targets>(initial ?? { training: { proteinG: 160, carbsG: 250, fatG: 70, daysPerWeek: 4 }, rest: { proteinG: 160, carbsG: 180, fatG: 70, daysPerWeek: 3 } });
  const sub = useSubmitState();
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string }>({});
  const set = (k: keyof Targets, f: keyof Targets["training"], v: string) => { setT((x) => ({ ...x, [k]: { ...x[k], [f]: Number(v.replace(/\D/g, "")) } })); setMsg({}); };
  const kcal = (d: Targets["training"]) => d.proteinG * 4 + d.carbsG * 4 + d.fatG * 9;
  return (
    <div>
      <div className="tg-grid" role="group" aria-label="Food targets">
        <span className="th">Day</span><span className="th">Days/wk</span><span className="th">P (g)</span><span className="th">C (g)</span><span className="th">F (g)</span><span className="th kcal">kcal</span>
        {DAY_ROWS.map(([k, label]) => (
          <div key={k} style={{ display: "contents" }}>
            <span className="day">{label}</span>
            {FIELDS.map(([f, what]) => <input key={f} className="num" inputMode="numeric" aria-label={`${label}: ${what}`} value={t[k][f]} onChange={(e) => set(k, f, e.target.value)} />)}
            <span className="kcal num">{kcal(t[k]).toLocaleString("en-GB")}</span>
          </div>
        ))}
      </div>
      <div className="lv-acts" style={{ marginTop: 14 }}>
        <SubmitButton type="button" phase={sub.phase} busyLabel="Publishing…" doneLabel="Published" onClick={() => void sub.run(async () => { const r = await saveTargetsAction(id, t, "").catch(() => ({ ok: false as const, error: "That didn't go. Try again." })); setMsg(r.ok ? { ok: true } : { error: r.error }); return r; })}>{initial ? "Publish new targets" : "Publish targets"}</SubmitButton>
        {msg.error && <span className="lv-msg err">{msg.error}</span>}
        {msg.ok && <span className="lv-msg ok">Published. They&apos;ll see them next time they open the app.</span>}
      </div>
    </div>
  );
}

/**
 * Rhys's reply to a check-in. Ctrl or Cmd + Enter sends. Once it's sent, focus goes straight to
 * the next check-in still waiting, so Rhys can work down the list without the mouse.
 */
export function ReplyBox({ inboxNext, checkinId, clientId, name, initial, attach, snippets, focus, hasVideo }: { focus?: ReplyFocusProps; /** a sent reply with a Loom on it */ hasVideo?: boolean; inboxNext?: string; checkinId: string; clientId: string; name?: string; initial: string | null; attach?: AttachOptions; snippets?: Snippet[] }) {
  const { emit, reduced } = useFeedback();
  const toast = useToast();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(initial ?? "");
  const sub = useSubmitState();
  const pending = sub.busy;
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string }>({});
  const [extras, setExtras] = useState<ReplyAttach>({});
  const [voice, setVoice] = useState<Blob|null>(null);
  const [recording, setRecording] = useState(false);
  const [loom, setLoom] = useState("");
  // a video-only reply is sent with no words ("")
  const sent = initial != null;
  // this one's sent: it stops counting as waiting straight away, before the page redraws
  const [gone, setGone] = useState(false);
  const loomOk = !loom.trim() || !!parseLoomUrl(loom);
  const video = sent ? !!hasVideo : !!loom.trim() && loomOk;
  const was = draftOf(focus?.now ?? null);
  const [agreed, setAgreed] = useState<FocusDraft | null>(was);
  const agreedNow = agreed ? readFocus(agreed, video) : null;
  const focusOk = !agreed || !!agreedNow?.ok;
  // half-written replies stay in this tab. Read after the first paint, so the server's page matches
  const draftKey = `reply:${checkinId}`;
  const [kept, setKept] = useState(false);
  useEffect(() => {
    const d = readDraft<{ text?: string; loom?: string; extras?: ReplyAttach; agreed?: FocusDraft | null }>(draftKey);
    if (d) {
      if (typeof d.text === "string") setText(d.text);
      if (typeof d.loom === "string") setLoom(d.loom);
      if (d.extras) setExtras(d.extras);
      if (d.agreed !== undefined) setAgreed(d.agreed);
    }
    setKept(true);
  }, [draftKey]);
  const changed = text !== (initial ?? "") || (!sent && (!!loom.trim() || Object.values(extras).some(Boolean))) || JSON.stringify(agreed) !== JSON.stringify(was);
  useEffect(() => {
    if (kept && !gone) writeDraft(draftKey, changed ? { text, loom, extras, agreed } : null);
  });
  const ready = !recording && focusOk && (!voice || !!text.trim()) && (!!text.trim() || (!sent && !!loom.trim())) && loomOk;
  // "Send & next" shows while another check-in on the page is still waiting; every send rechecks
  const router = useRouter();
  const [otherBox, setHasNext] = useState(false);
  const hasNext = !!inboxNext || otherBox;
  const [which, setWhich] = useState<"one" | "next">("one");
  useEffect(() => { if (gone) window.dispatchEvent(new Event(REPLIED)); }, [gone]);
  useEffect(() => {
    if (sent) return;
    const check = () => setHasNext([...document.querySelectorAll<HTMLTextAreaElement>("textarea[data-waiting]")].some((x) => x !== box.current));
    check();
    window.addEventListener(REPLIED, check);
    return () => window.removeEventListener(REPLIED, check);
  }, [sent]);
  const send = (goNext: boolean) => {
    if (pending || !ready || document.documentElement.dataset.recording === "1") return;
    emit("confirm");
    setMsg({});
    setWhich(goNext ? "next" : "one");
    // the next reply box still waiting, found now, before this one moves to Replied
    const waiting = [...document.querySelectorAll<HTMLTextAreaElement>("textarea[data-waiting]")];
    const next = waiting[waiting.indexOf(box.current!) + 1] ?? waiting.find((x) => x !== box.current);
    const nextId = goNext ? next?.dataset.replyFor : undefined;
    void sub.run(async () => {
      // a sent reply being edited keeps what it had; a new one sends what's ticked
      const r = await replyAction(checkinId, text, clientId, attach && !sent ? extras : undefined, sent ? undefined : loom, sent ? undefined : voice ?? undefined, focus ? (agreedNow?.ok ? agreedNow.focus : null) : undefined).catch(() => ({ ok: false as const, error: "That didn't go. Your reply's still here; try again." }));
      if (!r.ok) { setMsg({ error: r.error }); return r; }
      setMsg({ ok: true });
      writeDraft(draftKey, null);
      // the last one waiting: the empty list that comes next draws itself in, because of this tap
      if (!sent && !next && !inboxNext) markTap("replied");
      toast({ title: sent ? "Reply updated" : "Reply sent", body: name ? `${name} sees it on Today.` : "They see it on Today." });
      if (!sent) setGone(true);
      if (!sent && goNext && inboxNext) router.replace(inboxNext);
      if (nextId) {
        // the next check-in jumps to the top of the screen (no smooth scroll) and its reply box gets the
        // cursor. Checked again once the list has redrawn without this one, but only scrolled back if
        // it's gone off screen, so Rhys reading down it isn't pulled back.
        const go = (first = false) => {
          const card = document.getElementById(`ck-${nextId}`);
          if (card instanceof HTMLDetailsElement && first) card.open = true;
          const r = card?.getBoundingClientRect();
          if (card && r && (first || r.bottom < 80 || r.top > innerHeight - 120)) card.scrollIntoView({ block: "start" });
          const t = document.querySelector<HTMLTextAreaElement>(`textarea[data-reply-for="${nextId}"]`);
          if (t && document.activeElement !== t && (first || !document.activeElement || document.activeElement === document.body)) t.focus({ preventScroll: true });
        };
        go(true);
        // Only move the next name after confirmation. Leave the form and cursor still.
        if (!reduced && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          document.getElementById(`ck-${nextId}`)?.querySelector(".ck-h")?.animate?.(
            [{ opacity: .38, transform: "translateY(-5px)" }, { opacity: 1, transform: "translateY(0)" }],
            { duration: 175, easing: "cubic-bezier(.2,.75,.25,1)" },
          );
        }
        setTimeout(go, 250);
        setTimeout(go, 900);
      }
      return r;
    });
  };
  // a saved reply goes in where the cursor was (the box keeps its selection when it loses focus)
  const putSnippet = (id: string) => {
    const sn = snippets?.find((x) => x.id === id);
    const t = box.current;
    if (!sn || !t) return;
    emit("selection");
    const r = insertAt(text, t.selectionStart ?? text.length, t.selectionEnd ?? text.length, sn.body);
    const next = r.text.slice(0, 4000);
    setText(next);
    setMsg({});
    t.focus({ preventScroll: true });
    requestAnimationFrame(() => { t.setSelectionRange(Math.min(r.cursor, next.length), Math.min(r.cursor, next.length)); });
  };
  return (
    <div className="coach-compose">
      <h3>{sent ? "Your reply" : "Reply to "+(name || "check-in")}</h3>
      {snippets && <SnippetBar snippets={snippets} text={text} onUse={putSnippet} />}
      <textarea ref={box} value={text} onChange={(e) => { setText(e.target.value); setMsg({}); }} placeholder="What went well? What should they try next?" aria-label="Reply" maxLength={4000}
        data-reply-for={checkinId} data-waiting={sent || gone ? undefined : ""}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(true); } }} />
      {!sent && <VoiceRecorder busy={pending} voice={voice} onChange={setVoice} onRecording={setRecording} />}
      {!sent && <details className="coach-attachments">
        <summary>{!loomOk ? "Check the Loom link" : (loom.trim() || extras.numbers || extras.charts?.length || extras.photos) ? "Review attachments" : "Add attachments"}</summary>
        <LoomField value={loom} onChange={(v) => { setLoom(v); setMsg({}); }} id={checkinId} name={name} />
        {attach && <AttachPicker o={attach} value={extras} onChange={setExtras} />}
      </details>}
      {voice && !sent && <p className="t-xs dim">Voice notes aren&apos;t kept if you leave before sending.</p>}
      {focus && (agreed ? <FocusComposer id={checkinId} d={agreed} onChange={setAgreed} video={video} name={name} p={focus} />
        : <button type="button" className="btn btn-line focus-add" onClick={() => { emit("selection"); setAgreed(was ?? EMPTY_FOCUS); }}>Add a focus {name ?? "they"} will see</button>)}
      <div className="lv-acts" style={{ marginTop: 8 }}>
        {!sent && hasNext && (
          <SubmitButton type="button" phase={which === "next" ? sub.phase : "idle"} haptic={null} disabled={(pending && which !== "next") || (!ready && sub.phase === "idle")} onClick={() => send(true)} busyLabel="Sending…" doneLabel="Sent">Send &amp; next</SubmitButton>
        )}
        <SubmitButton type="button" className={!sent && hasNext ? "btn coach-alt" : "btn btn-accent"} phase={which === "one" ? sub.phase : "idle"} haptic={null} disabled={(pending && which !== "one") || (!ready && sub.phase === "idle")} onClick={() => send(false)} busyLabel="Sending…" doneLabel={sent ? "Updated" : "Sent"}>{sent ? "Update reply" : "Send reply"}</SubmitButton>
        <span className="t-xs dim coach-keys">{!sent && hasNext ? "Ctrl + Enter sends and goes to the next" : "or Ctrl + Enter"}</span>
        {msg.error && <span className="lv-msg err">{msg.error}</span>}
        {msg.ok && <span className="lv-msg ok">Sent.</span>}
      </div>
    </div>
  );
}

/**
 * Above the reply: pick a saved reply to put in at the cursor, or save what's written as a new one.
 * Saved replies are Rhys's alone (coach-only rows).
 */
function SnippetBar({ snippets, text, onUse }: { snippets: Snippet[]; text: string; onUse: (id: string) => void }) {
  const { emit } = useFeedback();
  const toast = useToast();
  const [naming, setNaming] = useState(false);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useSafeTransition();
  const save = () => {
    const problem = snippetProblem(title, text);
    if (problem) { emit("warning"); setErr(problem); return; }
    emit("confirm");
    start(async () => {
      const r = await saveSnippetAction({ title, body: text }).catch(() => ({ ok: false as const, error: "That didn't save. Try again." }));
      if (!r.ok) { setErr(r.error); return; }
      toast({ title: "Saved as a reply", body: `"${title.trim()}" is in Saved replies now.` });
      setNaming(false); setTitle(""); setErr(null);
    });
  };
  return (
    <div className="sn-bar">
      {snippets.length > 0 && (
        <select className="sn-pick" aria-label="Saved replies" value="" onChange={(e) => { if (e.target.value) onUse(e.target.value); }}>
          <option value="">Saved replies</option>
          {snippets.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </select>
      )}
      {naming ? (
        <span className="sn-name">
          <input aria-label="Name for this reply" placeholder="Name it, e.g. Deload week" maxLength={SNIPPET_TITLE_MAX} value={title} autoFocus
            onChange={(e) => { setTitle(e.target.value); setErr(null); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } if (e.key === "Escape") { setNaming(false); setErr(null); } }} />
          <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={save}>{busy ? "Saving" : "Save"}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setNaming(false); setErr(null); }}>Cancel</button>
        </span>
      ) : (
        <button type="button" className="btn btn-ghost btn-sm" disabled={!text.trim()} onClick={() => { emit("selection"); setNaming(true); }}>Save this as a reply</button>
      )}
      {err && <span className="lv-msg err">{err}</span>}
    </div>
  );
}

/** Rhys's saved replies on Set up: rename, change the words, or delete. New ones are saved from a reply. */
export function SnippetList({ snippets }: { snippets: Snippet[] }) {
  const [ask, confirmNode] = useConfirm();
  if (!snippets.length) {
    return <p className="sub">None yet. Write a reply to a check-in, then tap &ldquo;Save this as a reply&rdquo; to use it again.</p>;
  }
  return (
    <div className="sn-list">
      {confirmNode}
      {snippets.map((x) => <SnippetRow key={x.id} s={x} ask={ask} />)}
    </div>
  );
}

function SnippetRow({ s, ask }: { s: Snippet; ask: ReturnType<typeof useConfirm>[0] }) {
  const { emit } = useFeedback();
  const [title, setTitle] = useState(s.title);
  const [body, setBody] = useState(s.body);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useSafeTransition();
  const same = title.trim() === s.title && body.trim() === s.body;
  return (
    <details className="sn-row lv-disc">
      <summary><b>{s.title}</b><span className="s">{s.body.length > 90 ? `${s.body.slice(0, 90)}…` : s.body}</span></summary>
      <form className="sn-edit" aria-label={`Saved reply: ${s.title}`} onSubmit={(e) => {
        e.preventDefault();
        const problem = snippetProblem(title, body);
        if (problem) { emit("warning"); setMsg({ ok: false, text: problem }); return; }
        emit("confirm");
        start(async () => {
          const r = await saveSnippetAction({ id: s.id, title, body });
          setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
        });
      }}>
        <label>Name<input value={title} maxLength={SNIPPET_TITLE_MAX} onChange={(e) => { setTitle(e.target.value); setMsg(null); }} /></label>
        <label>Words<textarea value={body} maxLength={4000} onChange={(e) => { setBody(e.target.value); setMsg(null); }} /></label>
        <div className="lv-acts">
          <button className="btn btn-line btn-sm" disabled={busy || same}>{busy ? "Saving" : "Save"}</button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={async () => {
            emit("selection");
            if (!(await ask({ title: `Delete "${s.title}"?`, body: <p>It comes out of Saved replies. Replies you&apos;ve already sent stay as they are.</p>, yes: "Delete it", no: "Keep it" }))) return;
            start(async () => { const r = await deleteSnippetAction(s.id); if (!r.ok) setMsg({ ok: false, text: "That didn't go. Try again." }); });
          }}>Delete</button>
          <span className={`lv-msg ${msg?.ok ? "ok" : "err"}`} role="status">{msg?.text ?? ""}</span>
        </div>
      </form>
    </details>
  );
}
