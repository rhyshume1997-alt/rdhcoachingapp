/**
 * Live routes must never pull in the demo (src/prototype: synthetic clients, localStorage stores).
 * Walks the import graph from every live entry point and fails if it reaches src/prototype.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const SRC = path.join(ROOT, "src");
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const entries = [
  ...["app/app", "app/rhys", "app/signin", "app/setup", "app/invite", "app/api"].flatMap((d) => walk(path.join(SRC, d))),
  path.join(SRC, "proxy.ts"),
].filter((f) => /\.(tsx?|mjs)$/.test(f));

function resolve(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) if (existsSync(base + ext) && statSync(base + ext).isFile()) return base + ext;
  return null;
}

describe("live routes", () => {
  it("never import the demo prototype", () => {
    const seen = new Map<string, string>();
    const stack: [string, string][] = entries.map((e) => [e, "(entry)"]);
    const bad: string[] = [];
    while (stack.length) {
      const [file, from] = stack.pop()!;
      if (seen.has(file)) continue;
      seen.set(file, from);
      if (file.startsWith(path.join(SRC, "prototype"))) { bad.push(`${path.relative(ROOT, from)} -> ${path.relative(ROOT, file)}`); continue; }
      if (file.endsWith(".css")) continue;
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/(?:import|export)[^"']*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|^import\s+["']([^"']+)["']/gm)) {
        const r = resolve(file, m[1] ?? m[2] ?? m[3]!);
        if (r) stack.push([r, file]);
      }
    }
    expect(entries.length).toBeGreaterThan(15);
    expect(bad).toEqual([]);
  });
});
