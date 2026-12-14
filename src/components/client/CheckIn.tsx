"use client";

import { submit as submitTok } from "@/lib/motion/tokens";
import { SubmitButton, useSubmitState } from "@/components/feedback/Submit";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClientShell, ProtoBar } from "./ClientShell";
import { I } from "./icons";
import "./checkin.css";
import { Drawing } from "@/components/brand/Drawing";
import { DrawnCheck, Reveal, Stamp } from "@/components/motion/primitives";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { moment, spring, ui } from "@/lib/motion/tokens";
import { openOfflineDB, type CheckinAnswer, type OfflineCheckin } from "@/lib/offline/db";
import { addImage, getOrCreateDraft, missingRequired, removeImage, saveDraft, submitCheckin } from "@/lib/offline/checkin-store";
import { DAY_LONG, requiredIds, type CheckinTemplate, type PrefillSource, type Question } from "@/domain/coaching/plans";
import { fillRestFromLastWeek, lastWeekAnswer, prefillFromKnown, prefillFromLogs, startBoxes, weekLines, type Fill, type WeekLogs } from "@/domain/coaching/checkin-prefill";
import { useToast } from "@/components/feedback/Toast";
import { QuestionField } from "@/components/checkin/QuestionField";
import { CountUp, LevelBar } from "@/components/client/game/Game";
import { levelName, levelOf, POINTS } from "@/domain/engagement/game";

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

export interface CheckInFormProps {
  published: CheckinTemplate;
  version: number;
  /** the published version's id (live) or a demo key */
  formId: string;
  ownerKey: string;
  dueOn: string;
  /** numbers the app already knows (weekly averages), to prefill "prefillFrom" questions. Used when there's no `week`. */
  prefill?: Partial<Record<PrefillSource, number | null>>;
  /** the last 7 days from the client's own logs (live): the strip at the top and the number boxes it can answer */
  week?: WeekLogs | null;
  /** last week's answers (live), for "Same as last week" on choice and scale questions */
  lastAnswers?: Record<string, unknown> | null;
  todayHref: string;
  demo?: boolean;
  /** check-ins sent before this one (live), for "That's check-in 12 sent". It only counts up. */
  sentBefore?: number;
  /** the client's points before sending (live), so the sent screen can add this check-in's */
  points?: number;
}

const NO_PREFILL: Partial<Record<PrefillSource, number | null>> = {};
const allQuestions = (f: CheckinTemplate) => f.sections.flatMap((s) => s.questions);

/** Which number boxes this device has started with a number, per draft, so a box the client cleared stays clear. */
const offeredKey = (draftId: string) => `rdh-ci-offered:${draftId}`;
function readOffered(draftId: string): Record<string, number> {
  try { const v = JSON.parse(localStorage.getItem(offeredKey(draftId)) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
function writeOffered(draftId: string, v: Record<string, number>) {
  try { localStorage.setItem(offeredKey(draftId), JSON.stringify(v)); } catch { /* private mode: the box may fill again next time, never over typing */ }
}

export function CheckInForm({ published, version, formId, ownerKey, dueOn, prefill: known = NO_PREFILL, week = null, lastAnswers = null, todayHref, demo = false, sentBefore, points }: CheckInFormProps) {
  const { emit, celebrate } = useFeedback();
  const toast = useToast();
  /** the numbers the logs can put in this form's boxes (3+ days only), by question id */
  const fillsFor = useCallback((qs: Question[]): Record<string, Fill> => (week ? prefillFromLogs(qs, week) : prefillFromKnown(qs, known)), [week, known]);
  // set by the send tap, so the points only play straight after sending, never on a revisit
  const [gain, setGain] = useState<"none" | "sent" | "filled">("none");
  // set by the send tap too: the envelope closes and the seal presses on only straight after sending
  const [justSent, setJustSent] = useState(false);
  const db = useMemo(() => (typeof window === "undefined" ? null : openOfflineDB(ownerKey)), [ownerKey]);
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
      for (const [id, f] of Object.entries(fillsFor(allQuestions(published)))) prefill[id] = f.value;
      let draft = await getOrCreateDraft(db, { formId, formVersion: version, form: published, dueOn, prefill });
      // a draft started earlier in the week: empty number boxes get this week's logs, and an untouched
      // one moves on with them. Never over something typed, and never back into a box they cleared.
      if (draft.status === "draft") {
        const fills = fillsFor(allQuestions((draft.form as CheckinTemplate | undefined) ?? published));
        const r = startBoxes(draft.answers, fills, readOffered(draft.id));
        if (Object.keys(r.set).length) draft = await saveDraft(db, draft.id, { answers: { ...draft.answers, ...r.set } });
        writeOffered(draft.id, r.offered);
      }
      const map: Record<string, string> = {};
      for (const m of draft.media) {
        const rec = await db.media.get(m.id);
        if (rec) map[m.id] = URL.createObjectURL(rec.blob);
      }
      if (alive) { latest.current = draft; setC(draft); setUrls(map); }
    })();
    return () => { alive = false; };
  }, [db, published, version, formId, dueOn, fillsFor]);

  // a started check-in keeps the questions it opened with, even if Rhys publishes new ones
  const form = (c?.form as CheckinTemplate | undefined) ?? published;
  const questions = form.sections.flatMap((s) => s.questions);
  const REQUIRED = requiredIds(form);
  /** what the logs put in, so a box still holding it says where it came from */
  const fills = useMemo(() => fillsFor(allQuestions(form)), [fillsFor, form]);
  const lines = week ? weekLines(week) : [];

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

  /** last week's answers for the scores and choices still empty. Never text, numbers or photos. */
  const rest = c ? fillRestFromLastWeek(questions, c.answers, lastAnswers) : {};
  const restIds = Object.keys(rest);
  const fillRest = () => {
    if (!restIds.length) return;
    emit("confirm");
    void patch((cur) => ({ answers: { ...cur.answers, ...rest } }));
    toast({
      title: `${restIds.length} ${restIds.length === 1 ? "answer" : "answers"} filled in from last week`,
      body: "Change any that are different this week.",
      action: { label: "Undo", onClick: () => {
        emit("selection");
        // only the ones still as filled: anything changed since stays
        void patch((cur) => ({ answers: { ...cur.answers, ...Object.fromEntries(restIds.filter((id) => cur.answers[id] === rest[id]).map((id) => [id, null])) } }));
      } },
    });
  };
  const toMissing = () => {
    emit("selection");
    setShowMissing(true);
    document.getElementById(`q-${missing[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const sub = useSubmitState();
  const send = async () => {
    if (!db || !c || sub.busy) return;
    if (missing.length) {
      setShowMissing(true);
      emit("warning");
      sub.show(false);
      document.getElementById(`q-${missing[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    // inside the tap, before awaits: a level up if this check-in's points tip them over
    const levels = points != null && levelOf(points + POINTS.checkin).level > levelOf(points).level;
    emit(levels ? "levelUp" : "success");
    if (points != null) setGain("sent");
    setJustSent(true);
    setError(null);
    try {
      const done = await sub.run(async () => { await flush(); return submitCheckin(db, c.id, REQUIRED); });
      if (!done) return;
      latest.current = done;
      // the button goes green for a moment, then the sent screen
      window.setTimeout(() => {
        setC(done);
        window.scrollTo({ top: 0 });
        // sent: a small burst and a thumbs-up. The tap already gave the haptic.
        celebrate({ level: 4, moment: "checkIn", eyebrow: "Check-in sent", title: "Sent to Rhys", quiet: true, haptic: false });
      }, submitTok.seeMs);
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

  const proto = !demo ? null : (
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
      <ClientShell active="today" hideTabs read>
        {proto}
        <div className="ci ci-done">
          {/* the envelope closes (a wipe down from the flap), then the seal presses on. Still on a revisit */}
          <div className="ci-env">
            <Reveal play={justSent} from="top" duration={moment.settle} className="ci-env-art"><Drawing name="envelope" size={80} /></Reveal>
            <Stamp play={justSent} delay={moment.settle} duration={moment.seal} className="ci-seal"><DrawnCheck done size={18} stroke={3} color="var(--on-accent)" /></Stamp>
          </div>
          <p className="ci-receipt num" role="note">Sent to Rhys · {new Date(c.submittedAt!).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</p>
          <div className="label accent" style={{ marginTop: 22 }}>Check-in sent · {new Date(c.submittedAt!).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</div>
          <h1 className="d-xl" style={{ margin: "8px 0 10px" }}>Sent to Rhys</h1>
          <p className="t-s muted" style={{ margin: 0 }}>{demo ? <>Rhys will go through it and reply in Messages. The notification won&apos;t have any of your details in it.</> : <>Rhys will go through it and reply. You&apos;ll see the reply on Today.</>}</p>
          {sentBefore != null && (
            <p className="ci-tally">
              {sentBefore === 0 ? "Your first check-in with Rhys." : <>That&apos;s check-in <b className="num">{sentBefore + 1}</b> sent to Rhys.</>}{" "}
              Next one&apos;s due {new Date(Date.parse(`${dueOn}T12:00:00Z`) + 7 * 86_400_000).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}.
            </p>
          )}
          {gain !== "none" && points != null && (
            <GainOnSent points={points} filled={gain === "filled"} onArrive={() => setGain("filled")}
              onLevelUp={(n) => celebrate({ level: 4, moment: "levelUp", eyebrow: "Level up", title: `Level ${n}`, detail: levelName(n), haptic: false })} />
          )}
          <div className="ci-sum">
            <div><b className="num">{answered}</b><span>{answered === 1 ? "answer" : "answers"}</span></div>
            <div><b className="num">{photos}</b><span>{photos === 1 ? "progress photo" : "progress photos"}</span></div>
            <div><b className="num">{extras}</b><span>{extras === 1 ? "other image" : "other images"}</span></div>
          </div>
          <p className="t-xs dim">Saved on your phone. If you&apos;re offline it&apos;ll send when you&apos;re back.</p>
          <Link href={todayHref} className="btn btn-accent btn-lg btn-block" style={{ textDecoration: "none", marginTop: 18 }}>Back to today</Link>
        </div>
      </ClientShell>
    );
  }

  return (
    <ClientShell active="today" hideTabs read>
      {proto}
      <div className="ci">
        <header className="ci-top">
          <Link href={todayHref} className="icon-btn" data-back="" aria-label="Back to today (your answers are saved)"><I.close /></Link>
          <div className="ci-tt">
            <div className="d-s">{form.title}</div>
            <div className="t-xs muted">Due {DAY_LONG[form.dueDay - 1]} · {saved === "saving" ? "Saving…" : "Saved on this device"}</div>
          </div>
          <div className="ci-count num" aria-label={`${answered} of ${questions.length} answered`}>{answered}/{questions.length}</div>
        </header>
        <div className="ci-prog"><motion.div animate={{ scaleX: answered / questions.length }} transition={spring.settle} /></div>
        {/* the start of the form: a clipboard over the first section */}
        <Drawing name="clipboard" size={80} className="ci-drawing ci-intro" />

        {(lines.length > 0 || restIds.length > 0) && (
          <section className="ci-logs" aria-label="From your logs this week">
            {lines.length > 0 && <>
              <div className="ci-logs-h"><h2>From your logs this week</h2><span>Last 7 days</span></div>
              <ul className="ci-logs-list">
                {lines.map((l) => (
                  <li key={l.id}><span>{l.label}</span><b className="num">{l.value}</b>{l.note && <small>{l.note}</small>}</li>
                ))}
              </ul>
            </>}
            {restIds.length > 0 && (
              <div className="ci-rest">
                <button type="button" className="btn btn-line btn-sm" onClick={fillRest}>Fill the rest from last week</button>
                <span>{restIds.length} {restIds.length === 1 ? "score or choice" : "scores and choices"}. Never your written answers or photos.</span>
              </div>
            )}
          </section>
        )}

        {form.sections.map((sec) => (
          <section key={sec.id} className="ci-sec">
            <h2 className="ci-h">{sec.title}</h2>
            {sec.intro && <p className="t-xs muted" style={{ margin: "-6px 0 12px" }}>{sec.intro}</p>}
            {sec.questions.map((q) => {
              const v = c.answers[q.id];
              const fill = fills[q.id];
              const prev = lastAnswers ? lastWeekAnswer(q, lastAnswers[q.id]) : null;
              return (
                <div key={q.id} className="ci-qwrap">
                  <QuestionField q={q} value={v} onChange={(x) => answer(q.id, x)} onTap={() => emit("selection")} missing={showMissing && missing.includes(q.id)} />
                  {fill && v === fill.value && <p className="ci-from">From your logs{fill.days ? ` (${fill.days} days)` : ""}.</p>}
                  {prev != null && v !== prev && (
                    <button type="button" className="ci-same" onClick={() => { emit("selection"); void answer(q.id, prev); }}>
                      Same as last week <span>({prev})</span>
                    </button>
                  )}
                </div>
              );
            })}
          </section>
        ))}

        {(form.photos.slots.length > 0 || form.photos.extras > 0) && <section className="ci-sec">
          {form.photos.slots.length > 0 && <>
          <h2 className="ci-h">Progress photos</h2>
          <p className="t-xs muted" style={{ margin: "-6px 0 12px" }}>Optional. Same light, same spot each week. Only you and Rhys see these, and they never go on anything you share. Your phone strips the location data before they upload.</p>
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
          </>}

          {form.photos.extras > 0 && <>
          <h3 className="ci-h2">Other images</h3>
          <p className="t-xs muted" style={{ margin: "0 0 10px" }}>Meals, a screenshot of your steps, a form check still. Up to {form.photos.extras}.</p>
          <div className="ci-extras">
            <AnimatePresence initial={false}>
              {c.media.filter((m) => m.slot === "extra").map((m) => (
                <motion.div key={m.id} className="ci-extra" layout initial={{ opacity: 0, scale: ui.enterScale }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={spring.snap}>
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
          </>}
          {error && <p className="t-xs" role="alert" style={{ color: "var(--attention)" }}>{error}</p>}
        </section>}
      </div>

      <div className="ci-go">
        <div className="t-xs muted" style={{ flex: 1 }}>
          {missing.length ? <button type="button" className="ci-left" onClick={toMissing}>{missing.length} required left</button> : <>Ready to send</>}
        </div>
        <SubmitButton type="button" phase={sub.phase} className="btn btn-accent btn-lg" haptic={null} onClick={() => void send()} style={{ minWidth: 180 }} busyLabel="Sending…" doneLabel="Sent">
          Send to Rhys <I.arrow />
        </SubmitButton>
      </div>
    </ClientShell>
  );
}

/** This check-in's points: "+20" counts up, then the level bar fills. Plays once, straight after sending. */
function GainOnSent({ points, filled, onArrive, onLevelUp }: { points: number; filled: boolean; onArrive: () => void; onLevelUp: (n: number) => void }) {
  const arrive = useRef(onArrive);
  arrive.current = onArrive;
  useEffect(() => {
    if (filled) return;
    const t = setTimeout(() => arrive.current(), 900);
    return () => clearTimeout(t);
  }, [filled]);
  return (
    <div className="gm-gain" style={{ textAlign: "left", width: "100%" }} aria-label="Points">
      <div className="gm-gain-top">
        <span className="gm-gain-n"><CountUp value={POINTS.checkin} from={0} prefix="+" delay={0.3} /></span>
        <span className="gm-gain-k">points for sending it</span>
      </div>
      <LevelBar points={filled ? points + POINTS.checkin : points} href="/app/badges" onLevelUp={onLevelUp} />
    </div>
  );
}
