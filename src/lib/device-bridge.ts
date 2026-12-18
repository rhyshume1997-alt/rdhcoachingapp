import { reading, type Reading } from "@/domain/coaching/device-steps";

type Message = { data: string };
type Phone = Window & {
  webkit?: { messageHandlers?: { rdhSteps?: { postMessage: (day: string) => Promise<unknown> } } };
  rdhSteps?: { postMessage: (day: string) => void; onmessage: ((e: Message) => void) | null };
};

export function phone() {
  const w = window as Phone;
  if (w.webkit?.messageHandlers?.rdhSteps) return "Apple Health";
  if (w.rdhSteps) return "Health Connect";
  return null;
}

export async function readPhone(day: string): Promise<Reading> {
  const w = window as Phone;
  const apple = w.webkit?.messageHandlers?.rdhSteps;
  const android = w.rdhSteps;
  const absent = "No steps available. Check permission and sync your watch, then try again.";
  if (!apple && !android) throw new Error(absent);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const data = await Promise.race([
      apple ? apple.postMessage(day) : new Promise<unknown>((resolve, reject) => {
        android!.onmessage = e => {
          try { resolve(JSON.parse(e.data)); } catch { reject(); }
        };
        android!.postMessage(day);
      }),
      new Promise<never>((_, reject) => { timer = setTimeout(reject, 60000); }),
    ]);
    return reading(data, day);
  } catch { throw new Error(absent); }
  finally {
    clearTimeout(timer);
    if (android) android.onmessage = null;
  }
}
