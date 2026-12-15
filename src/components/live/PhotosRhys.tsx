"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { movePhotoAction, removePhotoAction } from "@/server/actions/coach";
import { PHOTO_SLOTS, SLOT_NAMES, ALT_MAX } from "@/domain/media/brand-photo";

interface P { id: string; slot: string; alt: string; hasPeople: boolean; createdAt: string }

export function PhotosRhys({ photos }: { photos: P[] }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [slot, setSlot] = useState("spare");
  const [alt, setAlt] = useState("");
  const [people, setPeople] = useState(false);
  const [ok, setOk] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [, start] = useTransition();

  async function upload() {
    const f = file.current?.files?.[0];
    if (!f) { setMsg("Pick a photo first."); return; }
    if (people && !ok) { setMsg("Tick that everyone in it has said yes. If you're not sure, don't use it."); return; }
    setBusy(true); setMsg("");
    const fd = new FormData();
    fd.set("file", f); fd.set("slot", slot); fd.set("alt", alt);
    fd.set("hasPeople", people ? "1" : "0"); fd.set("peopleOk", ok ? "1" : "0");
    try {
      const r = await fetch("/api/rhys/photos", { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) setMsg(j.error ?? "Couldn't save that photo.");
      else { setMsg("Added."); setAlt(""); setPeople(false); setOk(false); if (file.current) file.current.value = ""; router.refresh(); }
    } catch { setMsg("No connection. Try again."); }
    setBusy(false);
  }

  return (
    <>
      <section className="lv-sec">
        <h2 className="d-md">Add a photo</h2>
        <div style={{ display: "grid", gap: 12, maxWidth: 480 }}>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Photo" />
          <label>Goes on
            <select value={slot} onChange={(e) => setSlot(e.target.value)} style={{ display: "block", width: "100%", minHeight: 44 }}>
              {PHOTO_SLOTS.map((s) => <option key={s} value={s}>{SLOT_NAMES[s]}</option>)}
            </select>
          </label>
          <label>What's in it (for screen readers)
            <input value={alt} maxLength={ALT_MAX} onChange={(e) => setAlt(e.target.value)} style={{ display: "block", width: "100%", minHeight: 44 }} />
          </label>
          <label><input type="checkbox" checked={people} onChange={(e) => { setPeople(e.target.checked); if (!e.target.checked) setOk(false); }} /> There are people in it</label>
          {people && <label><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> Everyone in it has said yes to being in the app</label>}
          <button type="button" className="btn" disabled={busy} onClick={upload}>{busy ? "Adding…" : "Add photo"}</button>
          {msg && <p role="status" className="muted">{msg}</p>}
        </div>
      </section>
      <section className="lv-sec">
        <h2 className="d-md">Your photos</h2>
        {photos.length === 0 ? <p className="muted">None yet.</p> : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 220px), 1fr))" }}>
            {photos.map((p) => (
              <li key={p.id} style={{ minWidth: 0 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/brand/${p.id}`} alt={p.alt} style={{ display: "block", width: "100%", aspectRatio: "4 / 3", objectFit: "cover", borderRadius: 6 }} />
                <select aria-label="Goes on" value={p.slot} onChange={(e) => start(async () => { await movePhotoAction(p.id, e.target.value); router.refresh(); })} style={{ display: "block", width: "100%", minHeight: 44, marginTop: 8 }}>
                  {PHOTO_SLOTS.map((s) => <option key={s} value={s}>{SLOT_NAMES[s]}</option>)}
                </select>
                <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => { if (confirm("Take this photo down?")) start(async () => { await removePhotoAction(p.id); router.refresh(); }); }}>Take down</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
