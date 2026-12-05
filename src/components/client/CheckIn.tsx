"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { I } from "./icons";
import "./checkin.css";
import { DrawnCheck, Pressable } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { spring } from "@/lib/motion/tokens";
import { openOfflineDB, type CheckinAnswer, type OfflineCheckin } from "@/lib/offline/db";
import { addImage, getOrCreateDraft, missingRequired, removeImage, saveDraft, submitCheckin } from "@/lib/offline/checkin-store";
import { DEMO_OWNER } from "@/prototype/demo";
import * as F from "@/prototype/fixtures";

const form = F.checkinForm;
const questions = form.sections.flatMap((s) => s.questions);
const REQUIRED = questions.filter((q) => q.required).map((q) => q.id);
const MAX_EDGE = 1600;

/**
 * Re-encode an image on the device: fixes rotation, caps the long edge at 1600px and drops
 * every EXIF field (including GPS location) because only pixels are copied to the canvas.
 */
async function prepareImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  if (!file.type.startsWith("image/")) throw new Error("That file isn't an image");
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't process that image"))), "image/jpeg", 0.82));
  return { blob, width: w, height: h };
}

export function CheckIn() {
  const { emit } = useFeedback();
  const db = useMemo(() => (typeof window === "undefined" ? null : openOfflineDB(DEMO_OWNER)), []);
  const [c, setC] = useState<OfflineCheckin | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");
  const [showMissing, setShowMissing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Partial<OfflineCheckin> | null>(null);
  /** Always the newest draft, so async work (image processing) never writes over a newer change. */
  const latest = useRef<OfflineCheckin | null>(null);

  useEffect(() => {
    if (!db) return;
    let alive = true;
    (async () => {
      const prefill: Record<string, CheckinAnswer> = {};
      for (const q of questions) if (q.kind === "number" && q.prefill != null) prefill[q.id] = q.prefill;
      const draft = await getOrCreateDraft(db, { formId: form.id, formVersion: form.version, dueOn: F.checkIn.dueDate, prefill });
      const map: Record<string, string> = {};
      for (const m of draft.media) {
        const rec = await db.media.get(m.id);
        if (rec) map[m.id] = URL.createObjectURL(rec.blob);
      }
      if (alive) { latest.current = draft; setC(draft); setUrls(map); }
    })();
    return () => { alive = false; };
  }, [db]);

  // revoke object URLs only when leaving the screen (they are still on show until then)
  const urlsRef = useRef(urls);
  urlsRef.current = urls;
  useEffect(() => () => Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u)), []);

  type Patch = Partial<Pick<OfflineCheckin, "answers" | "media">>;

  const flush = useCallback(async () => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    const next = pending.current;
    const cur = latest.current;
    pending.current = null;
    if (db && cur && next) await saveDraft(db, cur.id, next);
    setSaved("saved");
  }, [db]);

  // text typed in the last moment before the app is closed or backgrounded still lands
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") void flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", onHide); };
  }, [flush]);

  /**
   * Optimistic local state, then a write to IndexedDB: typing is debounced by 300ms,
   * photo changes are written straight away (the image itself is already stored).
   */
  const patch = useCallback((fn: (cur: OfflineCheckin) => Patch, now = false) => {
    const cur = latest.current;
    if (!db || !cur) return Promise.resolve();
    const p = fn(cur);
    const next = { ...cur, ...p };
    latest.current = next;
    setC(next);
    pending.current = { ...(pending.current ?? {}), ...p };
    setSaved("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (now) return flush();
    saveTimer.current = setTimeout(() => void flush(), 300);
    return Promise.resolve();
  }, [db, flush]);

  const answer = (id: string, v: CheckinAnswer) => patch((cur) => ({ answers: { ...cur.answers, [id]: v } }));

  const addFiles = async (files: FileList | null, slot: string) => {
    if (!db || !c || !files?.length) return;
    setError(null);
    setBusy(slot);
    try {
      const room = slot === "extra" ? form.photos.extras - latest.current!.media.filter((m) => m.slot === "extra").length : 1;
      for (const f of Array.from(files).slice(0, Math.max(0, room))) {
        const img = await prepareImage(f);
        const id = await addImage(db, img, slot === "extra" ? "checkin_image" : "progress_photo");
        setUrls((u) => ({ ...u, [id]: URL.createObjectURL(img.blob) }));
        const old = slot === "extra" ? undefined : latest.current!.media.find((m) => m.slot === slot);
        // point the draft at the new image first, then drop the old blob, so a crash never leaves a dangling id
        await patch((cur) => ({ media: [...cur.media.filter((m) => m.id !== old?.id), { id, slot, caption: "" }] }), true);
        if (old) await removeImage(db, old.id);
      }
      emit("confirm");
    } catch (e) {
      emit("warning");
      setError(e instanceof Error ? e.message : "Couldn't add that image");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: string) => {
    if (!db || !c) return;
    emit("selection");
    await patch((cur) => ({ media: cur.media.filter((m) => m.id !== id) }), true);
    await removeImage(db, id);
  };

  const missing = c ? missingRequired(c, REQUIRED) : REQUIRED;
  const answered = c ? questions.filter((q) => c.answers[q.id] != null && c.answers[q.id] !== "").length : 0;

  const send = async () => {
    if (!db || !c) return;
    if (missing.length) {
      setShowMissing(true);
      emit("warning");
      document.getElementById(`q-${missing[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    emit("success"); // inside the tap, before awaits
    await flush();
    try {
      const done = await submitCheckin(db, c.id, REQUIRED);
      latest.current = done;
      setC(done);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send");
    }
  };

  const reset = async () => {
    if (!db) return;
    await db.checkins.clear();
    await db.media.clear();
    location.reload();
  };

  const proto = (
    <>
      <ProtoBar items={[{ href: "/client", label: "← Today" }, { href: "/client/workout", label: "Workout →" }, { href: "/coach", label: "Coach workspace →" }]} />
      <button onClick={reset} className="proto-reset" style={{ position: "fixed", left: 12, bottom: 12, zIndex: 100, fontSize: 12, color: "var(--dim)", border: "1px solid var(--line)", padding: "7px 10px", borderRadius: 4 }}>Reset demo check-in</button>
    </>
  );

  if (!c) return <ClientShell active="today" hideTabs>{proto}</ClientShell>;

  if (c.status === "submitted") {
    const photos = c.media.filter((m) => m.slot !== "extra").length;
    const extras = c.media.filter((m) => m.slot === "extra").length;
    return (
      <ClientShell active="today" hideTabs>
        {proto}
        <div className="ci ci-done">
          <motion.div className="ci-stamp" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.reward}>
            <DrawnCheck done size={40} stroke={3.2} />
          </motion.div>
          <div className="label accent" style={{ marginTop: 22 }}>Check-in sent · {new Date(c.submittedAt!).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</div>
          <h1 className="d-xl" style={{ margin: "8px 0 10px" }}>Sent to Rhys</h1>
          <p className="t-s muted" style={{ margin: 0 }}>Rhys reviews check-ins over the weekend and replies in Messages. You&apos;ll get a notification, without any of your details in it.</p>
          <div className="ci-sum">
            <div><b className="num">{answered}</b><span>{answered === 1 ? "answer" : "answers"}</span></div>
            <div><b className="num">{photos}</b><span>{photos === 1 ? "progress photo" : "progress photos"}</span></div>
            <div><b className="num">{extras}</b><span>{extras === 1 ? "other image" : "other images"}</span></div>
          </div>
          <p className="t-xs dim">Saved on this device and queued to send. If you&apos;re offline it goes as soon as you&apos;re back.</p>
          <Link href="/client" className="btn btn-accent btn-lg btn-block" style={{ textDecoration: "none", marginTop: 18 }}>Back to today</Link>
        </div>
      </ClientShell>
    );
  }

  return (
    <ClientShell active="today" hideTabs>
      {proto}
      <div className="ci">
        <header className="ci-top">
          <Link href="/client" className="icon-btn" aria-label="Back to today (your answers are saved)"><I.close /></Link>
          <div className="ci-tt">
            <div className="d-s">{form.title}</div>
            <div className="t-xs muted">Due {F.checkIn.due} · {saved === "saving" ? "Saving…" : "Saved on this device"}</div>
          </div>
          <div className="ci-count num" aria-label={`${answered} of ${questions.length} answered`}>{answered}/{questions.length}</div>
        </header>
        <div className="ci-prog"><motion.div animate={{ scaleX: answered / questions.length }} transition={spring.settle} /></div>

        {form.sections.map((sec) => (
          <section key={sec.title} className="ci-sec">
            <h2 className="ci-h">{sec.title}</h2>
            {sec.intro && <p className="t-xs muted" style={{ margin: "-6px 0 12px" }}>{sec.intro}</p>}
            {sec.questions.map((q) => {
              const v = c.answers[q.id];
              const miss = showMissing && missing.includes(q.id);
              return (
                <div key={q.id} id={`q-${q.id}`} className={`ci-q ${miss ? "miss" : ""}`}>
                  <label className="ci-ql" htmlFor={`in-${q.id}`}>
                    {q.label}{q.required ? <span className="req" aria-label="required">*</span> : <span className="opt">optional</span>}
                  </label>
                  {q.kind === "number" && (
                    <>
                      <div className="ci-num">
                        <input id={`in-${q.id}`} inputMode="decimal" value={v == null ? "" : String(v)} onChange={(e) => { const t = e.target.value.replace(/[^0-9.]/g, ""); answer(q.id, t === "" ? null : t.endsWith(".") ? t : Number(t)); }} />
                        <span>{q.unit}</span>
                      </div>
                      {q.help && <div className="ci-help">{q.help}</div>}
                    </>
                  )}
                  {q.kind === "scale" && (
                    <>
                      <div className="ci-scale" role="radiogroup" aria-label={q.label}>
                        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                          <button key={n} role="radio" aria-checked={v === n} onClick={() => { emit("selection"); answer(q.id, n); }}>{n}</button>
                        ))}
                      </div>
                      <div className="ci-ends"><span>{q.low}</span><span>{q.high}</span></div>
                    </>
                  )}
                  {q.kind === "choice" && (
                    <div className="ci-choice" role="radiogroup" aria-label={q.label}>
                      {q.options.map((o) => (
                        <button key={o} role="radio" aria-checked={v === o} onClick={() => { emit("selection"); answer(q.id, v === o ? null : o); }}>{o}</button>
                      ))}
                    </div>
                  )}
                  {q.kind === "text" && (
                    <textarea id={`in-${q.id}`} rows={3} maxLength={2000} placeholder={q.placeholder} value={typeof v === "string" ? v : ""} onChange={(e) => answer(q.id, e.target.value)} />
                  )}
                  {miss && <div className="ci-missmsg">Rhys needs this one</div>}
                </div>
              );
            })}
          </section>
        ))}

        <section className="ci-sec">
          <h2 className="ci-h">Progress photos</h2>
          <p className="t-xs muted" style={{ margin: "-6px 0 12px" }}>Optional. Same light, same spot each week. Only you and Rhys can see them, and they&apos;re never added to anything you share. Location data is removed on your phone before upload.</p>
          <div className="ci-slots">
            {form.photos.slots.map((sl) => {
              const m = c.media.find((x) => x.slot === sl.id);
              return (
                <div key={sl.id} className="ci-slot">
                  {m && urls[m.id] ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={urls[m.id]} alt={`${sl.label} progress photo`} />
                      <button className="ci-x" onClick={() => remove(m.id)} aria-label={`Remove ${sl.label.toLowerCase()} photo`}><I.close size={14} /></button>
                    </>
                  ) : (
                    <label className="ci-add">
                      <input type="file" accept="image/*" className="sr-only" onChange={(e) => { void addFiles(e.target.files, sl.id); e.target.value = ""; }} aria-label={`Add ${sl.label.toLowerCase()} photo`} />
                      {busy === sl.id ? <span className="t-xs">Processing…</span> : <><I.camera /><span>{sl.label}</span></>}
                    </label>
                  )}
                </div>
              );
            })}
          </div>

          <h3 className="ci-h2">Other images</h3>
          <p className="t-xs muted" style={{ margin: "0 0 10px" }}>Meals, a screenshot of your steps, a form check still. Up to {form.photos.extras}.</p>
          <div className="ci-extras">
            <AnimatePresence initial={false}>
              {c.media.filter((m) => m.slot === "extra").map((m) => (
                <motion.div key={m.id} className="ci-extra" layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={spring.snap}>
                  {urls[m.id] && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={urls[m.id]} alt={m.caption || "Attached image"} />
                  )}
                  <input className="ci-cap" placeholder="Add a caption" value={m.caption} maxLength={140} onChange={(e) => { const caption = e.target.value; patch((cur) => ({ media: cur.media.map((x) => (x.id === m.id ? { ...x, caption } : x)) })); }} aria-label="Caption" />
                  <button className="ci-x" onClick={() => remove(m.id)} aria-label="Remove image"><I.close size={14} /></button>
                </motion.div>
              ))}
            </AnimatePresence>
            {c.media.filter((m) => m.slot === "extra").length < form.photos.extras && (
              <label className="ci-add ci-add-wide">
                <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { void addFiles(e.target.files, "extra"); e.target.value = ""; }} aria-label="Attach images" />
                {busy === "extra" ? <span className="t-xs">Processing…</span> : <><I.plus /><span>Attach images</span></>}
              </label>
            )}
          </div>
          {error && <p className="t-xs" role="alert" style={{ color: "var(--attention)" }}>{error}</p>}
        </section>
      </div>

      <div className="ci-go">
        <div className="t-xs muted" style={{ flex: 1 }}>
          {missing.length ? <>{missing.length} required left</> : <>Ready to send</>}
        </div>
        <Pressable className="btn btn-accent btn-lg" feedback={null} onClick={send} style={{ minWidth: 180 }}>
          Send to Rhys <I.arrow />
        </Pressable>
      </div>
    </ClientShell>
  );
}
