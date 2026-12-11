/**
 * QA only. Preload (`node -r ./scripts/qa/fake-clock.cjs server.js`) that shifts the Node clock so a
 * simulation can walk a server through a day. FAKE_CLOCK_FILE holds an ISO time; the clock jumps
 * there when the file changes (checked every 100ms) and runs on from there.
 * Postgres keeps its own clock (now(), current_date), so only use this on the same London date.
 * It does nothing unless FAKE_CLOCK_FILE is set.
 */
const fs = require("node:fs");
const file = process.env.FAKE_CLOCK_FILE;
if (file) {
  const RealDate = Date;
  let offset = 0;
  let last = "";
  const read = () => {
    try {
      const t = fs.readFileSync(file, "utf8").trim();
      if (t && t !== last) { last = t; offset = RealDate.parse(t) - RealDate.now(); }
    } catch { /* keep the last offset */ }
  };
  read();
  setInterval(read, 100).unref();
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(RealDate.now() + offset); else super(...a); }
    static now() { return RealDate.now() + offset; }
  }
  // own copies of the statics: some runtimes copy Date's own properties, not inherited ones
  FakeDate.parse = RealDate.parse;
  FakeDate.UTC = RealDate.UTC;
  globalThis.Date = FakeDate;
}
