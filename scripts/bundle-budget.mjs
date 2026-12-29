/**
 * Start-up budget: what a build's index.html loads before the app can show Today (its script, the
 * chunks it preloads and its stylesheet), gzipped as the browser and the APK's WebView fetch it.
 * The rest of the app is lazy (src/shell/screens.tsx) and does not count.
 *
 *   node scripts/bundle-budget.mjs dist              report the size
 *   node scripts/bundle-budget.mjs dist --max 150    also fail above 150 KB (the Docker build, CI)
 *
 * Raise a budget only on purpose, in the PR that needs it, and say why there.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const args = process.argv.slice(2);
const dist = args[0] ?? "dist";
const max = args.includes("--max") ? Number(args[args.indexOf("--max") + 1]) : null;

const html = readFileSync(join(dist, "index.html"), "utf8");
const assets = [...html.matchAll(/(?:src|href)="\/?([^"]+\.(?:js|css))"/g)].map((m) => m[1]);
let total = 0;
for (const a of new Set(assets)) total += gzipSync(readFileSync(join(dist, a))).length;
const kb = total / 1024;

console.log(`start-up bundle (${dist}): ${assets.length} files, ${kb.toFixed(1)} KB gzipped${max ? `, budget ${max} KB` : ""}`);
if (max !== null && kb > max) {
  console.error(`bundle budget: ${kb.toFixed(1)} KB is over ${max} KB. Make the new code lazy, or raise the budget in package.json on purpose.`);
  process.exit(1);
}
