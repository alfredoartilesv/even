/**
 * Test coverage gate: runs the whole test suite with Node's V8 coverage, then checks two things.
 *
 *   1. The app and server as a whole (src/, server/, api/): lines, branches and functions each at
 *      least MIN percent. A file no test loads counts as not covered at all, line by line.
 *   2. The lines a branch adds or changes (git diff against BASE): at least MIN percent of them run
 *      in a test, so new code arrives with its tests and the total cannot drift down.
 *
 *   node scripts/coverage.mjs                 run the tests, check both (npm run health)
 *   node scripts/coverage.mjs --base <ref>    diff against <ref> (or COVERAGE_BASE; default: merge-base with origin/develop)
 *   node scripts/coverage.mjs --report        also list the least covered files
 *
 * Left out on purpose: the two entry files that only wire a target together (apps/<target>/main.tsx)
 * and the server's process entry points (server/cli.ts, server/node.ts). Their parts are tested.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const MIN = 80;
const DIRS = ["src", "server", "api"];
const EXCLUDE = [/^src\/apps\/[^/]+\/main\.tsx$/, /^server\/(cli|node)\.ts$/, /\.d\.ts$/];
const LCOV = join(ROOT, "coverage", "lcov.info");

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const report = args.includes("--report");

function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}
const rel = (p) => relative(ROOT, p).replaceAll("\\", "/");
const counted = (p) => DIRS.some((d) => p.startsWith(`${d}/`)) && !EXCLUDE.some((re) => re.test(p));

function runTests() {
  mkdirSync(join(ROOT, "coverage"), { recursive: true });
  const tests = readdirSync(join(ROOT, "tests"))
    .filter((f) => f.endsWith(".test.ts"))
    .map((f) => `tests/${f}`);
  const r = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--import",
      "./tests/setup.ts",
      "--experimental-test-module-mocks",
      "--test",
      "--experimental-test-coverage",
      "--test-reporter=dot",
      "--test-reporter-destination=stdout",
      "--test-reporter=lcov",
      `--test-reporter-destination=${LCOV}`,
      ...tests,
    ],
    { cwd: ROOT, stdio: "inherit" },
  );
  if (r.status !== 0) process.exit(r.status ?? 1);
}

/** lcov.info -> { file: { lines: Map<line, hits>, brf, brh, fnf, fnh } } for the counted files. */
function readLcov() {
  const out = new Map();
  let cur = null;
  for (const raw of readFileSync(LCOV, "utf8").split(/\r?\n/)) {
    const [tag, rest = ""] = raw.split(/:(.*)/s);
    if (tag === "SF") {
      const p = rel(join(ROOT, rest));
      cur = counted(p) ? { lines: new Map(), brf: 0, brh: 0, fnf: 0, fnh: 0 } : null;
      if (cur) out.set(p, cur);
    } else if (!cur) continue;
    else if (tag === "DA") {
      const [line, hits] = rest.split(",").map(Number);
      cur.lines.set(line, hits);
    } else if (tag in { BRF: 1, BRH: 1, FNF: 1, FNH: 1 }) cur[tag.toLowerCase()] = Number(rest);
  }
  return out;
}

/** Lines of a file no test loaded that would run: not blank, not a comment, not a type or import. */
function codeLines(path) {
  const lines = [];
  let block = false;
  let typeDepth = 0;
  readFileSync(join(ROOT, path), "utf8")
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const l = raw.trim();
      if (block) {
        if (l.includes("*/")) block = false;
        return;
      }
      if (l.startsWith("/*")) {
        if (!l.includes("*/")) block = true;
        return;
      }
      if (typeDepth > 0 || /^(export\s+)?(interface|type)\s/.test(l)) {
        typeDepth += (l.match(/[{(<]/g) ?? []).length - (l.match(/[})>]/g) ?? []).length;
        if (typeDepth < 0) typeDepth = 0;
        return;
      }
      if (!l || l.startsWith("//") || /^(import|export)\s.*from\s/.test(l) || /^import\s/.test(l)) return;
      lines.push(i + 1);
    });
  return lines;
}

const pct = (hit, all) => (all === 0 ? 100 : (100 * hit) / all);
const fmt = (n) => `${n.toFixed(1)}%`;

if (!args.includes("--no-run")) runTests();
const lcov = readLcov();
const all = DIRS.flatMap((d) => files(join(ROOT, d)))
  .map(rel)
  .filter(counted);

let lf = 0,
  lh = 0,
  brf = 0,
  brh = 0,
  fnf = 0,
  fnh = 0;
const perFile = [];
for (const p of all) {
  const f = lcov.get(p);
  if (f) {
    const hit = [...f.lines.values()].filter((h) => h > 0).length;
    lf += f.lines.size;
    lh += hit;
    brf += f.brf;
    brh += f.brh;
    fnf += f.fnf;
    fnh += f.fnh;
    perFile.push([p, hit, f.lines.size]);
  } else {
    // Never loaded: every line is uncovered, and the file has at least one function nobody ran.
    const n = codeLines(p).length;
    lf += n;
    fnf += 1;
    perFile.push([p, 0, n]);
  }
}

const totals = { lines: pct(lh, lf), branches: pct(brh, brf), functions: pct(fnh, fnf) };
console.log(
  `\ncoverage of ${all.length} files: lines ${fmt(totals.lines)} (${lh} of ${lf}), branches ${fmt(totals.branches)}, functions ${fmt(totals.functions)} (minimum ${MIN}%)`,
);
if (report) {
  for (const [p, hit, n] of perFile
    .filter((row) => row[2] > 20)
    .sort((a, b) => a[1] / a[2] - b[1] / b[2] || b[2] - a[2])
    .slice(0, 25))
    console.log(`  ${fmt(pct(hit, n)).padStart(6)}  ${String(n - hit).padStart(4)} uncovered  ${p}`);
}
const failed = Object.entries(totals).filter(([, v]) => v < MIN);
for (const [k, v] of failed) console.error(`coverage: ${k} ${fmt(v)} is under ${MIN}%`);

// The branch's own lines.
function git(...a) {
  const r = spawnSync("git", a, { cwd: ROOT, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}
// CI names the PR's base (COVERAGE_BASE); locally it is where this branch left develop.
const base = flag("--base") ?? process.env.COVERAGE_BASE ?? git("merge-base", "HEAD", "origin/develop");
let diffFailed = false;
if (!base || git("rev-parse", "--is-inside-work-tree") !== "true") {
  console.log("diff coverage: no git history or base here, skipped");
} else {
  // Committed and uncommitted changes alike, so the check sees what the PR will hold.
  const diff = git("diff", "-U0", "--no-color", base, "--", ...DIRS) ?? "";
  const changed = new Map();
  let file = null;
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) {
      const p = l.slice(4).replace(/^b\//, "");
      file = p !== "/dev/null" && counted(p) && /\.(ts|tsx)$/.test(p) ? p : null;
      if (file) changed.set(file, []);
    } else if (file && l.startsWith("@@")) {
      const m = /\+(\d+)(?:,(\d+))?/.exec(l);
      const start = Number(m[1]);
      const n = m[2] === undefined ? 1 : Number(m[2]);
      for (let i = 0; i < n; i++) changed.get(file).push(start + i);
    }
  }
  // New files not yet added to git count whole.
  for (const p of (git("ls-files", "--others", "--exclude-standard", "--", ...DIRS) ?? "").split("\n")) {
    if (p && counted(p) && /\.(ts|tsx)$/.test(p))
      changed.set(
        p,
        readFileSync(join(ROOT, p), "utf8")
          .split(/\r?\n/)
          .map((_, i) => i + 1),
      );
  }
  let dn = 0,
    dh = 0;
  const misses = [];
  for (const [p, lines] of changed) {
    const f = lcov.get(p);
    const code = f ? null : new Set(codeLines(p));
    for (const line of lines) {
      if (f) {
        if (!f.lines.has(line)) continue;
        dn++;
        if (f.lines.get(line) > 0) dh++;
        else misses.push(`${p}:${line}`);
      } else if (code.has(line)) {
        dn++;
        misses.push(`${p}:${line}`);
      }
    }
  }
  const d = pct(dh, dn);
  console.log(`diff coverage against ${base.slice(0, 9)}: ${dh} of ${dn} changed lines run in a test (${fmt(d)}, minimum ${MIN}%)`);
  if (d < MIN) {
    diffFailed = true;
    console.error(`coverage: changed lines ${fmt(d)} is under ${MIN}%. Not covered:\n  ${misses.slice(0, 40).join("\n  ")}`);
  }
}

if (failed.length || diffFailed) process.exit(1);
