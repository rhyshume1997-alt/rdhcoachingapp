"use client";

import { useEffect, useRef, useState } from "react";
import { dailyCsv, type Reading } from "@/domain/coaching/device-steps";
import { phone, readPhone } from "@/lib/device-bridge";
import "./devices.css";

export function DeviceSteps({ day, demo = false, apply, disabled = false }: {
  day: string; demo?: boolean; apply?: (steps: number) => void; disabled?: boolean;
}) {
  const [hub, setHub] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [preview, setPreview] = useState<Reading | null>(null);
  const [note, setNote] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!demo) setHub(phone()); }, [demo]);
  async function load(upload?: File) {
    setPending(true); setPreview(null); setNote("");
    try {
      if (upload && upload.size > 128000) throw new Error("Choose a daily totals file under 128 KB.");
      const result = upload ? dailyCsv(await upload.text(), day)
        : demo ? { day, steps: 10482 } : await readPhone(day);
      setPreview(result);
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn’t read steps."); }
    finally { setPending(false); }
  }
  return <div className="device-read">
    <p className="t-s muted">{demo ? "Demo only. Try a sample day without reading your phone." : hub
      ? `Read the daily step total from ${hub}. No other health data is requested.`
      : `Choose a CSV with Date,Steps and one total per day, e.g. ${day},8420. The file stays on this device.`}</p>
    <input ref={file} hidden type="file" accept=".csv,text/csv" aria-label="Daily step totals" onChange={e => {
      const picked = e.target.files?.[0]; e.target.value = "";
      if (picked) void load(picked);
    }} />
    {!preview && <button type="button" className="btn btn-line" disabled={pending || disabled}
      onClick={() => demo || hub ? void load() : file.current?.click()}>
      {pending ? "Reading…" : demo ? "Try sample sync" : hub ? "Read steps" : "Choose steps CSV"}
    </button>}
    <div role="status">
      {preview && <><strong className="num">{preview.steps.toLocaleString("en-GB")} steps</strong>
        <p className="t-s muted">{preview.day} · {demo ? "Sample" : hub ?? "CSV"}</p>
        <p className="t-s">{apply ? demo ? "Replaces the demo total on this screen." : "Replaces this day’s step entry. Check it before you save your habits." : "Preview only. To log steps, open Daily habits on Today."}</p></>}
      {note && <p className="t-s">{note}</p>}
    </div>
    {preview && <div className="device-actions">
      {apply && <button type="button" className="btn btn-accent" disabled={disabled} onClick={() => {
        apply(preview.steps); setPreview(null); setNote(demo ? "Sample applied." : "Steps filled in. Save your habits when ready.");
      }}>Use total</button>}
      <button type="button" className="btn btn-line" onClick={() => setPreview(null)}>Discard</button>
    </div>}
  </div>;
}

export function Devices({ day, demo = false }: { day: string; demo?: boolean }) {
  return <section className="section devices">
    <div className="device-panel">
      <h2 className="d-s">Daily steps</h2>
      <DeviceSteps day={day} demo={demo} />
    </div>
    <h2 className="d-s">Set up your source</h2>
    <p className="t-s muted">Use one daily total. Your phone combines readings from compatible devices. In a browser, use a daily CSV or enter steps by hand.</p>
    {[
      ["Apple Watch", "Pair your watch with your iPhone. Check Steps in Apple Health. In the RDH iPhone build, choose Read steps and allow access to Steps."],
      ["Garmin", "In Garmin Connect, enable sharing Steps with Apple Health or Health Connect on supported phones. Sync your watch in Garmin Connect first."],
      ["Oura Ring", "Open Oura settings, connect Apple Health or Health Connect and allow Steps to be exported. Open Oura to sync your ring."],
      ["Android watches", "Allow your watch app to write steps to Health Connect. Check its daily total before giving RDH permission to read steps."],
    ].map(([name, copy]) => <details key={name}><summary>{name}</summary><p className="t-s muted">{copy}</p></details>)}
    <h2 className="d-s">You decide what to share</h2>
    <p className="t-s muted">Reads happen only when requested in a compatible phone build. Nothing goes to your coach until you save your habits. Remove access in Apple Health or Health Connect at any time. Previously saved entries stay in your log.</p>
  </section>;
}
