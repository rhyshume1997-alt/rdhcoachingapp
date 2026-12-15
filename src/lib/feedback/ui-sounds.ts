/*
 * The four UI sounds, made with WebAudio (no files to download). Short, low gain, low-passed. Only ever
 * played from the sound adapter, which is off unless the person switches sound on.
 */
function lowpass(ctx: AudioContext, hz: number) {
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(hz, ctx.currentTime);
  f.Q.setValueAtTime(0.7, ctx.currentTime);
  f.connect(ctx.destination);
  return f;
}

type Blip = { start: number; f0: number; f1?: number; peak: number; dur: number; type?: OscillatorType; ramp?: number };

function blips(ctx: AudioContext, hz: number, list: Blip[]) {
  const t0 = ctx.currentTime;
  const filter = lowpass(ctx, hz);
  for (const b of list) {
    const start = t0 + b.start;
    const end = start + b.dur;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = b.type ?? "triangle";
    osc.frequency.setValueAtTime(b.f0, start);
    if (b.f1) osc.frequency.exponentialRampToValueAtTime(b.f1, start + (b.ramp ?? 0.02));
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(b.peak, start + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain);
    gain.connect(filter);
    osc.start(start);
    osc.stop(end + 0.002);
  }
}

/** a set logged: one soft tick, 55ms */
export const playSetTick = (ctx: AudioContext) => blips(ctx, 1400, [{ start: 0, f0: 760, f1: 420, peak: 0.14, dur: 0.053, ramp: 0.022 }]);
/** a habit ticked: two quick steps up, 110ms */
export const playHabit = (ctx: AudioContext) => blips(ctx, 1600, [
  { start: 0, f0: 520, f1: 480, peak: 0.09, dur: 0.044 },
  { start: 0.048, f0: 690, f1: 650, peak: 0.11, dur: 0.06 },
]);
/** a personal best: three notes climbing, 145ms */
export const playPb = (ctx: AudioContext) => blips(ctx, 1500, [
  { start: 0, f0: 294, peak: 0.1, dur: 0.044 },
  { start: 0.042, f0: 370, peak: 0.11, dur: 0.048 },
  { start: 0.084, f0: 440, peak: 0.13, dur: 0.059 },
]);
/** rest over: two soft taps, 140ms (not used yet: the rest timer doesn't emit a feedback kind) */
export const playRestDone = (ctx: AudioContext) => blips(ctx, 1100, [
  { start: 0, f0: 340, f1: 260, peak: 0.11, dur: 0.06, type: "sine", ramp: 0.024 },
  { start: 0.072, f0: 340, f1: 260, peak: 0.12, dur: 0.066, type: "sine", ramp: 0.024 },
]);
