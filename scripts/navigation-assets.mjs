// Next splits each route differently in each production build. Only publish hashed
// JS/CSS paths, never page responses, component props or an authenticated URL.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { writeFileSync, existsSync } from "node:fs";

const require = createRequire(import.meta.url);
const dist = resolve(process.env.NEXT_DIST_DIR || ".next");
const client = "rhys/(main)/clients/[id]";
const groups = {
  daily: ["app/train", "app/food", "app/progress", "app/more", "app"],
  coach: ["rhys/(main)/clients", "rhys/(main)/check-ins", "rhys/(main)/bookings", "rhys/(main)"],
  panels: [client, client + "/programme", client + "/meals", client + "/roadmap"],
};
const result = {};
for (const [key, routes] of Object.entries(groups)) {
  const files = new Set();
  for (const route of routes) {
    try {
      globalThis.__RSC_MANIFEST = {};
      require(resolve(dist, "server/app", route, "page_client-reference-manifest.js"));
      const [manifest] = Object.values(globalThis.__RSC_MANIFEST);
      const entries = table => Object.entries(table).filter(([name]) => name.endsWith("/" + route + "/page")).flatMap(([, files]) => files);
      const paths = [...entries(manifest.entryJSFiles), ...entries(manifest.entryCSSFiles).map(item => item.path)];
      if (!paths.length) throw Error("empty asset list");
      for (const file of paths) {
        if (/^static\/chunks\/[\w.-]+\.(js|css)$/.test(file) && existsSync(resolve(dist, file))) files.add("/_next/" + file);
      }
    } catch {
      console.warn("Skipping optional navigation hints for", route);
    }
  }
  result[key] = [...files];
}
writeFileSync(resolve(dist, "static/rdh-navigation.json"), JSON.stringify(result));
