"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { movePhotoAction, removePhotoAction } from "@/server/actions/coach";
import { PHOTO_SLOTS, SLOT_NAMES, ALT_MAX } from "@/domain/media/brand-photo";

/**
 * Re-draws a photo as a plain JPEG on this device (long edge 1600). That takes out where it was taken,
 * and lets a phone photo the server can't read (HEIC from an iPhone) go through when this browser can open it.
 * If the browser can't open it, the original goes up and the server decides.
 */
async function toJpeg(f: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const g = cv.getContext("2d");
    if (!g) return f;
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/jpeg", 0.88));
    return blob && blob.size > 0 ? blob : f;
  } catch { return f; }
}

interface P { id: string; slot: string; alt: string; hasPeople: boolean; createdAt: string }

export function PhotosRhys({ photos }: { photos: P[] }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [slot, setSlot] = useState("group");
  const [alt, setAlt] = useState("");
    const [ok, setOk] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [, start] = useTransition();

  async function upload() {
    const files = Array.from(file.current?.files ?? []);
    if (files.length === 0) { setMsg("Pick your photos first."); return; }
    if (!ok) { setMsg("Tick the box to say everyone in them has said yes."); return; }
    setBusy(true); setMsg("");
    let done = 0; let bad = "";
    for (const f of files) {
      const fd = new FormData();
      const jpg = await toJpeg(f);
      fd.set("file", jpg, f.name.replace(/\.[^.]+$/, "") + ".jpg"); fd.set("slot", slot); fd.set("alt", alt || "A photo from the gym");
      fd.set("hasPeople", "1"); fd.set("peopleOk", "1");
      try {
        const r = await fetch("/api/rhys/photos", { method: "POST", body: fd });
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (r.ok) done++; else bad = j.error ?? `Couldn't save one (error ${r.status}).`;
      } catch { bad = "No connection. Try again."; }
    }
    if (file.current) file.current.value = "";
    setMsg(bad ? `Added ${done} of ${files.length}. ${bad}` : `Added ${done}.`);
    setBusy(false);
    router.refresh();
  }

  return (
    <>
      <section className="lv-sec">
        <h2 className="d-md">Add photos</h2>
        <div style={{ display: "grid", gap: 12, maxWidth: 480 }}>
          <input ref={file} type="file" multiple accept="image/*,.heic,.heif" aria-label="Photo" />
          <label>Goes on
            <select value={slot} onChange={(e) => setSlot(e.target.value)} style={{ display: "block", width: "100%", minHeight: 44 }}>
              {PHOTO_SLOTS.map((s) => <option key={s} value={s}>{SLOT_NAMES[s]}</option>)}
            </select>
          </label>
          <label>Short description (optional)
            <input value={alt} maxLength={ALT_MAX} onChange={(e) => setAlt(e.target.value)} style={{ display: "block", width: "100%", minHeight: 44 }} />
          </label>
          <label><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> Everyone in these has said yes to being in the app</label>
          <button type="button" className="btn" disabled={busy} onClick={upload}>{busy ? "Adding…" : "Add photos"}</button>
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
