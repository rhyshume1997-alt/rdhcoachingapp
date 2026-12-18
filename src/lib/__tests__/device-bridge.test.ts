import { afterEach, expect, it, vi } from "vitest";
import { dailyCsv, reading } from "@/domain/coaching/device-steps";
import { phone, readPhone } from "../device-bridge";

const day = "2026-12-05";
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("uses only one total for the selected London date", () => {
  expect(dailyCsv("Date,Steps\r\n2026-12-04,6200\r\n2026-12-05,0", day)).toEqual({ day, steps: 0 });
  expect(() => dailyCsv("date,steps\n2026-12-04,12", day)).toThrow(/No total/);
  expect(() => dailyCsv("date,steps\n2026-12-05,12\n2026-12-05,13", day)).toThrow(/one source/);
  expect(() => dailyCsv("date,steps\n2026-12-05,1,000", day)).toThrow();
  expect(() => dailyCsv("date,steps,notes\n2026-12-05,1,abc", day)).toThrow();
});

it("keeps a missing or invalid total out of the draft", () => {
  for (const steps of [null, undefined, false, -1, 1.5, "8", Infinity, 100001]) {
    expect(() => reading({ day, steps }, day)).toThrow();
  }
  expect(() => reading({ day: "2026-12-04", steps: 5000 }, day)).toThrow();
});

it("only passes the date to Apple and discards unexpected fields", async () => {
  const postMessage = vi.fn().mockResolvedValue({ day, steps: 4521, other: "discard" });
  vi.stubGlobal("window", { webkit: { messageHandlers: { rdhSteps: { postMessage } } } });
  expect(phone()).toBe("Apple Health");
  expect(await readPhone(day)).toEqual({ day, steps: 4521 });
  expect(postMessage).toHaveBeenCalledWith(day);
  postMessage.mockRejectedValueOnce(new Error("denied"));
  await expect(readPhone(day)).rejects.toThrow(/No steps/);
});

it("clears the Android handler after each read or cancellation", async () => {
  const bridge = { onmessage: null as null | ((e: { data: string }) => void), postMessage: vi.fn() };
  vi.stubGlobal("window", { rdhSteps: bridge });
  expect(phone()).toBe("Health Connect");
  for (const data of [JSON.stringify({ day, steps: 9032 }), "null", "bad"]) {
    const result = readPhone(day);
    bridge.onmessage!({ data });
    if (data.startsWith("{")) expect(await result).toEqual({ day, steps: 9032 });
    else await expect(result).rejects.toThrow();
    expect(bridge.onmessage).toBeNull();
  }
});

it("does not invent readings when the bridge is absent or times out", async () => {
  vi.stubGlobal("window", {});
  expect(phone()).toBeNull();
  await expect(readPhone(day)).rejects.toThrow();
  vi.useFakeTimers();
  vi.stubGlobal("window", { rdhSteps: { postMessage: vi.fn() } });
  const result = expect(readPhone(day)).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(60001);
  await result;
});
