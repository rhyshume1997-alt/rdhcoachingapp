"use client";

import { useEffect, useRef, useState } from "react";
import { dailyCsv, type Reading } from "@/domain/coaching/device-steps";
import { phone, readPhone } from "@/lib/device-bridge";
import { saveHabitDayAction } from "@/server/actions/client";
import "./devices.css";

export function DeviceSteps({ day, demo = false, apply, disabled = false, habit }: {
  day: string; demo?: boolean; apply?: (steps: number) => void; habit?: string | null; disabled?: boolean;
}) {
  const [hub, setHub] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [preview, setPreview] = useState<Reading | null>(null);
  const [note, setNote] = useState("");
  const [hasRead, setHasRead] = useState(false);
  const canSave = !!habit && !demo;
  async function save() {
    if (!preview || !habit || pending || demo || preview.day !== day) return;
    setPending(true);
    try {
      const r = await saveHabitDayAction(day, [{ habitKey: habit, value: preview.steps, done: false }], false);
      if (!r.ok) { setNote(r.error); return; }
      setPreview(null);
      setNote(`${preview.steps.toLocaleString("en-GB")} steps saved to Daily habits.`);
    } catch { setNote("Couldn’t confirm your steps. Check Daily habits or try again."); }
    finally { setPending(false); }
  }
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!demo) setHub(phone()); }, [demo]);
  async function load(upload?: File) {
    setPending(true); setPreview(null); setNote("");
    try {
      if (upload && upload.size > 128000) throw new Error("Choose a daily totals file under 128 KB.");
      const result = upload ? dailyCsv(await upload.text(), day)
        : demo ? { day, steps: 10482 } : await readPhone(day);
      setPreview(result);
      if (hub) setHasRead(true);
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn’t read steps."); }
    finally { setPending(false); }
  }
  return <div className="device-read">
    <p className="t-s muted">{demo ? "Demo only. Try a sample day without reading your phone." : hub
      ? `Share just your step total from ${hub}. You choose when to read it.`
      : `This web app can’t read your phone’s health data directly. Import a CSV with Date,Steps and one total per day, e.g. ${day},8420.`}</p>
    <input ref={file} hidden type="file" accept=".csv,text/csv" aria-label="Daily step totals" onChange={e => {
      const picked = e.target.files?.[0]; e.target.value = "";
      if (picked) void load(picked);
    }} />
    {!preview && <button type="button" className="btn btn-accent" disabled={pending || disabled}
      onClick={() => demo || hub ? void load() : file.current?.click()}>
      {pending ? "Reading…" : demo ? "Try sample sync" : hub ? hasRead ? "Refresh steps" : hub === "Apple Health" ? "Connect Apple Health" : "Set up Health Connect" : "Choose steps CSV"}
    </button>}
    <div role="status">
      {preview && <><strong className="num">{preview.steps.toLocaleString("en-GB")} steps</strong>
        <p className="t-s muted">{preview.day} · {demo ? "Sample" : hub ?? "CSV"}</p>
        <p className="t-s">{canSave ? "Saving replaces today’s step total and shares it with your coach." : apply ? demo ? "Replaces the demo total on this screen." : "Replaces this day’s step entry. Check it before you save your habits." : "Preview only. Open Daily habits to check your step targets."}</p></>}
      {note && <p className="t-s">{note}</p>}
    </div>
    {preview && <div className="device-actions">
      {canSave && <button type="button" className="btn btn-accent" disabled={pending} onClick={() => void save()}>{pending ? "Saving…" : "Save to habits"}</button>}
      {apply && <button type="button" className="btn btn-accent" disabled={disabled} onClick={() => {
        apply(preview.steps); setPreview(null); setNote(demo ? "Sample applied." : "Steps filled in. Save your habits when ready.");
      }}>Use total</button>}
      <button type="button" className="btn btn-line" disabled={pending} onClick={() => { setPreview(null); setNote(""); }}>Discard</button>
    </div>}
  </div>;
}

export function Devices({ day, demo = false, habit }: { day: string; demo?: boolean; habit?: string | null }) {
  return <section className="section devices">
    <div className="device-panel">
      <h2 className="d-s">Daily steps</h2>
      <DeviceSteps day={day} demo={demo} habit={habit} />
    </div>
    <h2 className="d-s">Watches and rings</h2>
    <p className="t-s muted">Choose one source for steps. Sync your watch or ring first, then check the total on your phone.</p>
    {[
      ["Apple Health", "In the native RDH iPhone app, tap Connect Apple Health and allow Steps. Check your total before saving."],
      ["Apple Watch", "Pair your watch with your iPhone. Open Health, then Activity and Steps. Your watch shares through Apple Health."],
      ["Google Health Connect", "On Android, give your tracker permission to write steps to Health Connect. In the native RDH app, choose Set up Health Connect and allow step reading."],
      ["Garmin", "In Garmin Connect, enable sharing Steps with Apple Health or Health Connect on supported phones. Sync your watch in Garmin Connect first."],
      ["Oura Ring", "Open Oura settings, connect Apple Health or Health Connect and allow Steps to be exported. Open Oura to sync your ring."],
      ["Android watches", "Allow your watch app to write steps to Health Connect. Check its daily total before giving RDH permission to read steps."],
    ].map(([name, copy]) => <details key={name}><summary>{name}</summary><p className="t-s muted">{copy}</p></details>)}
    <h2 className="d-s">You decide what to share</h2>
    <p className="t-s muted">Reads happen only when requested in a compatible phone build. Nothing goes to your coach until you save your habits. Remove access in Apple Health or Health Connect at any time. Previously saved entries stay in your log.</p>
  </section>;
}
