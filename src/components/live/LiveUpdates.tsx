"use client";

import { useSafeTransition } from "@/components/feedback/useSafeTransition";
import { useConfirm } from "@/components/ui/Confirm";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { audienceLabel, fmtBytes, looksLikePdf, MAX_PDF_BYTES, type Audience, type Win } from "@/domain/coaching/broadcasts";
import { fmtDate } from "@/lib/dates";
import "@/components/coach/updates.css";
import { removeFileAction, sendAnnouncementAction, sendWinAction, takeDownAnnouncementAction } from "@/server/actions/coach";
import type { SentAnnouncement, SentFile } from "@/server/live/from-rhys";

type Named = { id: string; name: string };
type ClientLite = Named & { tierId: string | null };
const day = (iso: string) => fmtDate(iso);

/** Everyone, some tiers, or some clients. Clients never see who else got something. */
function AudiencePicker({ value, onChange, tiers, clients, withAnnouncementOnly = false }: {
  value: Audience | "announcement"; onChange: (a: Audience | "announcement") => void; tiers: Named[]; clients: ClientLite[]; withAnnouncementOnly?: boolean;
}) {
  const kind = value === "announcement" ? "announcement" : value.kind;
  const ids = value === "announcement" || value.kind === "all" ? [] : value.kind === "tiers" ? value.tierIds : value.clientIds;
  const pick = (k: string) => onChange(k === "announcement" ? "announcement" : k === "all" ? { kind: "all" } : k === "tiers" ? { kind: "tiers", tierIds: [] } : { kind: "clients", clientIds: [] });
  const toggle = (id: string, on: boolean) => {
    const next = on ? [...ids, id] : ids.filter((x) => x !== id);
    onChange(kind === "tiers" ? { kind: "tiers", tierIds: next } : { kind: "clients", clientIds: next });
  };
  const list = kind === "tiers" ? tiers : kind === "clients" ? clients : [];
  return (
    <div>
      <div className="lv-acts" role="radiogroup" aria-label="Who it's for">
        {withAnnouncementOnly && <label className="lv-check"><input type="radio" checked={kind === "announcement"} onChange={() => pick("announcement")} /> Only with an announcement</label>}
        <label className="lv-check"><input type="radio" checked={kind === "all"} onChange={() => pick("all")} /> Everyone</label>
        <label className="lv-check"><input type="radio" checked={kind === "tiers"} onChange={() => pick("tiers")} /> Some tiers</label>
        <label className="lv-check"><input type="radio" checked={kind === "clients"} onChange={() => pick("clients")} /> Some clients</label>
      </div>
      {list.length > 0 && (
        <div className="lv-acts" style={{ marginTop: 8 }}>
          {list.map((x) => <label key={x.id} className="lv-check"><input type="checkbox" checked={ids.includes(x.id)} onChange={(e) => toggle(x.id, e.target.checked)} /> {x.name}</label>)}
        </div>
      )}
      {kind === "tiers" && tiers.length === 0 && <p className="lv-msg">No tiers yet. Make them in Questions &amp; habits.</p>}
    </div>
  );
}

export function LiveUpdates({ announcements, files, tiers, clients }: { announcements: SentAnnouncement[]; files: SentFile[]; tiers: Named[]; clients: ClientLite[] }) {
  const router = useRouter();
  const [ask, confirmNode] = useConfirm();
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const tierName = (id: string) => tiers.find((t) => t.id === id)?.name ?? "a tier";
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? "a client";

  // announcement
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [aud, setAud] = useState<Audience | "announcement">({ kind: "all" });
  const [pinned, setPinned] = useState(false);
  const [fileId, setFileId] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const send = () => start(async () => {
    const r = await sendAnnouncementAction({ title, body, audience: aud, pinned, fileId: fileId || null });
    if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
    emit("success");
    setTitle(""); setBody(""); setPinned(false); setFileId("");
    setMsg({ ok: "Sent. It's on their From Rhys page now." });
    router.refresh();
  });

  // file
  const input = useRef<HTMLInputElement>(null);
  const filesSec = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState("");
  const [fTitle, setFTitle] = useState("");
  const [fNote, setFNote] = useState("");
  const [fAud, setFAud] = useState<Audience | "announcement">("announcement");
  const [fMsg, setFMsg] = useState<{ ok?: string; error?: string }>({});
  const [uploading, setUploading] = useState(false);
  const upload = async () => {
    const file = input.current?.files?.[0];
    if (!file) { setFMsg({ error: "Pick a PDF." }); return; }
    if (file.size > MAX_PDF_BYTES) { setFMsg({ error: "That's over 20MB. Compress it or split it up." }); return; }
    if (!looksLikePdf(new Uint8Array(await file.slice(0, 8).arrayBuffer()))) { setFMsg({ error: "That isn't a PDF. Export it as a PDF and try again." }); return; }
    const fd = new FormData();
    fd.set("file", file);
    fd.set("title", fTitle || file.name.replace(/\.pdf$/i, ""));
    fd.set("note", fNote);
    fd.set("audience", fAud === "announcement" ? "announcement" : JSON.stringify(fAud));
    setUploading(true);
    try {
      const r = await fetch("/api/rhys/files", { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as { error?: string; id?: string };
      if (!r.ok) { emit("warning"); setFMsg({ error: j.error ?? "Couldn't upload that. Try again." }); return; }
      emit("success");
      setFTitle(""); setFNote(""); setPicked(""); if (input.current) input.current.value = "";
      setFMsg({ ok: fAud === "announcement" ? "Uploaded. Attach it to an announcement above." : "Uploaded. It's in their files now." });
      if (fAud === "announcement" && j.id) setFileId(j.id);
      router.refresh();
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      {confirmNode}
      <section className="lv-sec">
        <h2 className="d-s">Send an announcement</h2>
        <div className="lv-card lv-narrow">
          <div className="lv-fields" style={{ gridTemplateColumns: "1fr" }}>
            <label>Title<input value={title} maxLength={80} onChange={(e) => { setTitle(e.target.value); setMsg({}); }} placeholder="Christmas opening hours" /></label>
            <label>Message<textarea rows={6} value={body} maxLength={2000} onChange={(e) => { setBody(e.target.value); setMsg({}); }} placeholder="Write it like you'd say it." /></label>
          </div>
          <div className="lv-f" style={{ margin: "12px 0 6px" }}>Who it&apos;s for</div>
          <AudiencePicker value={aud} onChange={(a) => { setAud(a); setMsg({}); }} tiers={tiers} clients={clients} />
          <div className="lv-acts" style={{ marginTop: 12 }}>
            <label className="lv-check"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> Pin to the top of their Today until they&apos;ve read it</label>
            <label className="lv-check">Attach
              <select value={fileId} aria-label="Attach a file" onChange={(e) => {
                if (e.target.value !== "__upload") { setFileId(e.target.value); return; }
                // upload one first: jump to Files, set up for this announcement
                setFAud("announcement");
                filesSec.current?.scrollIntoView({ block: "start" });
                filesSec.current?.querySelector<HTMLInputElement>("input[type=file]")?.focus({ preventScroll: true });
              }}>
                <option value="">No file</option>
                {files.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
                <option value="__upload">Upload a PDF…</option>
              </select>
            </label>
          </div>
          <div className="lv-acts" style={{ marginTop: 12 }}>
            <button className="btn btn-accent" disabled={pending || !title.trim() || !body.trim()} onClick={send}>{pending ? "Sending…" : "Send"}</button>
          </div>
          {msg.error && <p className="lv-msg err">{msg.error}</p>}
          {msg.ok && <p className="lv-msg ok">{msg.ok}</p>}
        </div>
      </section>

      <section className="lv-sec">
        <h2 className="d-s">Sent</h2>
        {announcements.length === 0 && <p className="sub">Nothing sent yet.</p>}
        {announcements.map((a) => (
          <div key={a.id} className="lv-card">
            <div className="lv-acts" style={{ justifyContent: "space-between" }}>
              <b>{a.title}</b>
              <span className="t-xs dim">{day(a.sentAt)} · {audienceLabel(a.audience, tierName, clientName)}{a.pinned ? " · pinned" : ""}</span>
            </div>
            <p style={{ whiteSpace: "pre-wrap", margin: "8px 0" }}>{a.body}</p>
            {a.fileId && <p className="t-xs dim" style={{ margin: "0 0 8px" }}>With {files.find((f) => f.id === a.fileId)?.title ?? "a file that's since been removed"}</p>}
            <div className="lv-acts" style={{ justifyContent: "space-between" }}>
              <span className="t-xs dim num">Read by {a.read} of {a.reached}</span>
              <button className="lv-x" disabled={pending} onClick={async () => { if (await ask({ title: "Take it down?", body: `"${a.title}" disappears from their app straight away.`, yes: "Take it down", no: "Leave it up" })) start(async () => { await takeDownAnnouncementAction(a.id); router.refresh(); }); }}>Take down</button>
            </div>
          </div>
        ))}
      </section>

      <section className="lv-sec" ref={filesSec} style={{ scrollMarginTop: 20 }}>
        <h2 className="d-s">Files</h2>
        <div className="lv-card lv-narrow">
          <div className="lv-f" style={{ marginBottom: 6 }}>PDF</div>
          <div className="lv-acts" style={{ marginBottom: 12 }}>
            <label className="btn btn-line cu-upload">
              {picked ? "Choose another" : "Choose a PDF"}
              <input ref={input} type="file" accept="application/pdf,.pdf" aria-label="PDF" onChange={(e) => { const f = e.target.files?.[0]; setPicked(f?.name ?? ""); if (f && !fTitle) setFTitle(f.name.replace(/\.pdf$/i, "").slice(0, 80)); setFMsg({}); }} />
            </label>
            <span className="t-s muted">{picked || "Nothing chosen yet."}</span>
          </div>
          <div className="lv-fields">
            <label>Name clients see<input value={fTitle} maxLength={80} onChange={(e) => setFTitle(e.target.value)} placeholder="Eating out guide" /></label>
            <label>Note (optional)<input value={fNote} maxLength={140} onChange={(e) => setFNote(e.target.value)} placeholder="Read before the holidays" /></label>
          </div>
          <div className="lv-f" style={{ margin: "12px 0 6px" }}>Who it&apos;s for</div>
          <AudiencePicker value={fAud} onChange={setFAud} tiers={tiers} clients={clients} withAnnouncementOnly />
          <div className="lv-acts" style={{ marginTop: 12 }}>
            <button className="btn btn-line" disabled={uploading} onClick={() => void upload()}>{uploading ? "Uploading…" : "Upload"}</button>
            <span className="t-xs dim">PDFs only, up to 20MB.</span>
          </div>
          {fMsg.error && <p className="lv-msg err">{fMsg.error}</p>}
          {fMsg.ok && <p className="lv-msg ok">{fMsg.ok}</p>}
        </div>
        {files.map((f) => (
          <div key={f.id} className="lv-card">
            <div className="lv-acts" style={{ justifyContent: "space-between" }}>
              <span><b>{f.title}</b>{f.note && <span className="t-xs dim"> · {f.note}</span>}</span>
              <span className="t-xs dim">{fmtBytes(f.sizeBytes)} · {f.inAnnouncementOnly ? "With an announcement" : audienceLabel(f.audience as Audience, tierName, clientName)} · {day(f.addedAt)}</span>
            </div>
            <div className="lv-acts" style={{ marginTop: 8 }}>
              <a className="lv-x" href={`/api/files/${f.id}`} target="_blank" rel="noopener">Open</a>
              <button className="lv-x" disabled={pending} onClick={async () => { if (await ask({ title: "Remove this file?", body: `Clients can't open "${f.title}" any more.`, yes: "Remove it", no: "Keep it" })) start(async () => { await removeFileAction(f.id); router.refresh(); }); }}>Remove</button>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

const WIN_KINDS = [
  { id: "pr", label: "A PR" },
  { id: "strength", label: "Getting stronger" },
  { id: "consistency", label: "Turning up" },
  { id: "milestone", label: "A milestone" },
];

/** A personal note about something they did. Never for extra volume, extra sessions or bodyweight. */
export function WinBox({ clientId, name, wins }: { clientId: string; name: string; wins: Win[] }) {
  const router = useRouter();
  const { emit } = useFeedback();
  const [pending, start] = useSafeTransition();
  const [kind, setKind] = useState("pr");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const send = () => start(async () => {
    const r = await sendWinAction(clientId, kind, text);
    if (!r.ok) { emit("warning"); setMsg({ error: r.error }); return; }
    emit("success");
    setText("");
    setMsg({ ok: `Sent. ${name} sees it on their From Rhys page.` });
    router.refresh();
  });
  return (
    <div className="lv-card lv-narrow">
      <div className="lv-fields" style={{ gridTemplateColumns: "200px 1fr" }}>
        <label>For<select value={kind} onChange={(e) => setKind(e.target.value)}>{WIN_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
        <label>Message<textarea rows={2} maxLength={500} value={text} onChange={(e) => { setText(e.target.value); setMsg({}); }} placeholder={`Proper work ${name}. That's a PR.`} /></label>
      </div>
      <p className="t-xs dim">Quote the real set. Nothing for extra sessions, extra volume or the scale.</p>
      <button className="btn btn-line" disabled={pending || !text.trim()} onClick={send}>{pending ? "Sending…" : "Send win"}</button>
      {msg.error && <p className="lv-msg err">{msg.error}</p>}
      {msg.ok && <p className="lv-msg ok">{msg.ok}</p>}
      {wins.length > 0 && (
        <div style={{ marginTop: 12 }}>
          {wins.map((w) => <p key={w.id} className="t-xs dim" style={{ margin: "4px 0" }}>{day(w.sentAt)} · {w.text}</p>)}
        </div>
      )}
    </div>
  );
}
