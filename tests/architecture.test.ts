import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/**
 * The layer rules from docs/architecture.md section 3, checked on the import graph:
 *   apps/<target> -> shell and everything below it; never another target
 *   shell -> screens, domain, ui, platform, db, core (the app frame every target shares for now)
 *   screens -> other screens, domain, ui, platform, db, core
 *   domain -> other domain, db, core: never a screen, ui or platform, so never Capacitor
 *   ui -> core.   db -> core.   core -> nothing.   platform -> db, core (and the native plugins)
 * Everything below apps/ is shared by every target; a target diverges in apps/<target>/, with
 * its own start, shell or copy of a screen.
 */

const SRC = resolve(import.meta.dirname, "../src");
const NATIVE = /^@capacitor|^@aparajita/;

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(f)) out.push(p);
  }
  return out;
}

const files = walk(SRC);
const rel = (p: string) => relative(SRC, p).split("\\").join("/");
/** "core", "domain", ... or "apps/<target>". */
const layer = (p: string) => {
  const [top, sub] = rel(p).split("/");
  return top === "apps" ? `apps/${sub}` : top;
};

interface Imp {
  spec: string;
  typeOnly: boolean;
  target: string | null;
}

function imports(file: string): Imp[] {
  const src = readFileSync(file, "utf8");
  const out: Imp[] = [];
  for (const m of src.matchAll(/^\s*(import|export)\s+(type\s+)?[^"';]*?from\s+["']([^"']+)["']/gm)) {
    const spec = m[3];
    let target: string | null = null;
    if (spec.startsWith(".")) {
      // Modules the Vercel function loads name their .js output (tests/vercelFunction.test.ts).
      const base = spec.replace(/.js$/, "");
      for (const ext of [".ts", ".tsx", "/index.ts", ""]) {
        const cand = resolve(dirname(file), (ext === "" ? spec : base) + ext);
        if (existsSync(cand) && statSync(cand).isFile()) {
          target = cand;
          break;
        }
      }
    }
    out.push({ spec, typeOnly: Boolean(m[2]), target });
  }
  for (const m of src.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) out.push({ spec: m[1], typeOnly: false, target: null });
  return out;
}

const graph = new Map(files.map((f) => [f, imports(f)]));

/** Path of runtime imports from file to a native package, or null. */
function nativePath(file: string, seen = new Set<string>()): string[] | null {
  if (seen.has(file)) return null;
  seen.add(file);
  for (const i of graph.get(file) ?? []) {
    if (i.typeOnly) continue;
    if (NATIVE.test(i.spec)) return [rel(file), i.spec];
    if (i.target) {
      const p = nativePath(i.target, seen);
      if (p) return [rel(file), ...p];
    }
  }
  return null;
}

test("every relative import resolves", () => {
  const broken = [...graph].flatMap(([f, imps]) =>
    imps.filter((i) => i.spec.startsWith(".") && !i.target && !i.spec.endsWith(".css") && !i.spec.includes("?")).map((i) => `${rel(f)} -> ${i.spec}`),
  );
  assert.deepEqual(broken, []);
});

test("code outside platform, screens, shell and apps never reaches a native plugin at runtime", () => {
  const bad = files
    .filter((f) => ["core", "db", "domain", "ui"].includes(layer(f)))
    .map((f) => nativePath(f))
    .filter((p): p is string[] => p !== null)
    .map((p) => p.join(" -> "));
  assert.deepEqual(bad, []);
});

test("native plugins are imported only in platform/", () => {
  const bad = [...graph].flatMap(([f, imps]) =>
    layer(f) === "platform" ? [] : imps.filter((i) => !i.typeOnly && NATIVE.test(i.spec)).map((i) => `${rel(f)} -> ${i.spec}`),
  );
  assert.deepEqual(bad, []);
});

test("layers only depend downwards", () => {
  const shared = ["screens", "domain", "ui", "platform", "db", "core"];
  const allowed: Record<string, string[]> = {
    core: ["core"],
    db: ["db", "core"],
    platform: ["platform", "db", "core"],
    ui: ["ui", "core"],
    domain: ["domain", "db", "core"],
    screens: shared,
    shell: ["shell", ...shared],
  };
  const bad: string[] = [];
  for (const [f, imps] of graph) {
    for (const i of imps) {
      if (!i.target) continue;
      const from = layer(f);
      const to = layer(i.target);
      const ok = from.startsWith("apps/") ? to === from || to === "shell" || shared.includes(to) : allowed[from]?.includes(to);
      if (!ok) bad.push(`${rel(f)} -> ${rel(i.target)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("source lives only in the known layers, and every target has its entry", () => {
  const layers = new Set(["core", "db", "domain", "platform", "ui", "screens", "shell"]);
  const stray = files.map(layer).filter((l) => !layers.has(l) && !l.startsWith("apps/"));
  assert.deepEqual([...new Set(stray)], []);
  for (const t of readdirSync(join(SRC, "apps"))) assert.ok(existsSync(join(SRC, "apps", t, "main.tsx")), `apps/${t}/main.tsx`);
});

test("every build names its target: web for Vercel, the web container and dev:web, Android for the APK", () => {
  const root = resolve(import.meta.dirname, "..");
  const read = (f: string) => readFileSync(join(root, f), "utf8");
  const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  assert.match(pkg.scripts["build:web"], /vite build --mode web/);
  assert.match(pkg.scripts["vercel-build"], /npm run build:web/);
  assert.doesNotMatch(pkg.scripts.build, /--mode/, "the plain build is the Android one (android:sync, the APK)");
  assert.match(read("Dockerfile"), /FROM deps AS web[\s\S]*?vite build --mode web/);
  assert.match(read("scripts/dev-web.mjs"), /"--mode", "web"/);
  assert.match(read("index.html"), /src="\/src\/apps\/%TARGET%\/main\.tsx"/);
  assert.match(read("scripts/android-harden.mjs"), /builtFor !== "android"/);
});

test("no module imports itself back at runtime: the import graph has no cycles", () => {
  // Tarjan's strongly connected components over runtime imports (a type-only cycle costs nothing).
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];
  let next = 0;
  const visit = (v: string) => {
    index.set(v, next);
    low.set(v, next++);
    stack.push(v);
    onStack.add(v);
    for (const i of graph.get(v) ?? []) {
      if (i.typeOnly || !i.target || !graph.has(i.target)) continue;
      if (!index.has(i.target)) {
        visit(i.target);
        low.set(v, Math.min(low.get(v)!, low.get(i.target)!));
      } else if (onStack.has(i.target)) low.set(v, Math.min(low.get(v)!, index.get(i.target)!));
    }
    if (low.get(v) !== index.get(v)) return;
    const part: string[] = [];
    let w: string;
    do {
      w = stack.pop()!;
      onStack.delete(w);
      part.push(rel(w));
    } while (w !== v);
    if (part.length > 1) cycles.push(part);
  };
  for (const f of files) if (!index.has(f)) visit(f);
  assert.deepEqual(cycles, [], "modules that import each other: move what both need into a lower module");
});

/** Files already over the limit, at most as long as they are now: they may only shrink. */
const LONG_FILES: Record<string, number> = {
  "domain/claude/actions.ts": 1113,
  "domain/claude/tools.ts": 755,
  "domain/food/food.ts": 602,
  "domain/mealprep/mealPrep.ts": 507,
  "screens/food/FoodHome.tsx": 909,
  "screens/me/MeHome.tsx": 652,
  "screens/mealprep/ReadyView.tsx": 667,
  "screens/mealprep/RecipesView.tsx": 511,
  "screens/today/TodayDesk.tsx": 589,
  "screens/today/TodayScreen.tsx": 648,
  "ui/kit.tsx": 639,
};
const MAX_LINES = 500;

test(`no source file grows past ${MAX_LINES} lines, and the longer ones only get shorter`, () => {
  const over: string[] = [];
  for (const f of files) {
    const n = readFileSync(f, "utf8").split("\n").length;
    const cap = LONG_FILES[rel(f)] ?? MAX_LINES;
    if (n > cap) over.push(`${rel(f)}: ${n} lines (at most ${cap}); split it by what its parts do`);
  }
  assert.deepEqual(over, []);
  for (const [f, cap] of Object.entries(LONG_FILES)) {
    const p = join(SRC, f);
    if (existsSync(p) && readFileSync(p, "utf8").split("\n").length < cap) {
      assert.fail(`${f} is shorter now: lower its entry in LONG_FILES to its length (or drop it under ${MAX_LINES})`);
    }
  }
});

const ROOT = resolve(SRC, "..");
const codeFiles = (dir: string) => (existsSync(join(ROOT, dir)) ? walk(join(ROOT, dir)) : []);

test("every export is used somewhere else: by other code or by a test", () => {
  const exporting = [...files, ...codeFiles("server")];
  const everything = [...exporting, ...codeFiles("api"), ...codeFiles("scripts"), ...codeFiles("tests")].map((f) => [f, readFileSync(f, "utf8")] as const);
  const unused: string[] = [];
  for (const f of exporting) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|class|interface|type|enum)\s+(\w+)/gm)) {
      const word = new RegExp(`\\b${m[1]}\\b`);
      if (!everything.some(([g, text]) => g !== f && word.test(text))) unused.push(`${relative(ROOT, f).split("\\").join("/")}: ${m[1]}`);
    }
  }
  assert.deepEqual(unused, [], "drop the export (or the code, if its own file does not use it either)");
});

test("no any in the code, and the lint opt-outs only go down", () => {
  const code = [...files, ...codeFiles("server"), ...codeFiles("api")].map((f) => readFileSync(f, "utf8")).join("\n");
  // Comments say "any" in plain English; only code counts.
  const statements = code
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\/?\*)/.test(l))
    .join("\n");
  const anys = statements.match(/(:\s*any\b|\bas any\b|<any>)/g) ?? [];
  assert.equal(anys.length, 0, "type it, or use unknown and narrow it");
  // Each is a hook whose dependencies are left out on purpose (it would re-run on every change);
  // remove one when its hook no longer needs it.
  const optOuts = code.match(/(eslint|oxlint)-disable/g) ?? [];
  assert.ok(optOuts.length <= 7, `${optOuts.length} lint opt-outs, at most 7`);
  assert.equal(code.match(/@ts-(ignore|expect-error|nocheck)/g)?.length ?? 0, 0, "no type checks switched off");
});
