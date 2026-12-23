/**
 * npm run docs:screens
 *
 * Captures every screen of the Android app at phone size, then the web app's side menu and wide
 * screens, in light and dark, and writes the HTML docs:
 *   docs/screens/index.html    every tab and view, with what it shows
 *   docs/screens/palette.html  the color palette (src/ui/palette.css) with contrast ratios
 *   docs/screens/img/*.webp    the captures
 *
 * How: Vite serves the real app with the native database swapped for an in-memory demo one
 * (vite.config.ts, demoDatabase.ts), and a headless Chrome (CHROME_PATH, or the usual install
 * paths) is driven over the DevTools protocol. Nothing leaves the PC; no message is sent to Claude.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "vite";

const ROOT = resolve(import.meta.dirname, "../..");
const OUT = join(ROOT, "docs/screens");
const IMG = join(OUT, "img");
const WIDTH = 390;
const HEIGHT = 844;
const MAX_HEIGHT = 2600;

interface Viewport {
  width: number;
  height: number;
  mobile: boolean;
}
const PHONE: Viewport = { width: WIDTH, height: HEIGHT, mobile: true };

// ---- Chrome over the DevTools protocol ----

const CHROMES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((p): p is string => Boolean(p));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function launchChrome() {
  const bin = CHROMES.find((p) => existsSync(p));
  if (!bin) throw new Error("No Chrome or Edge found. Set CHROME_PATH.");
  const port = 9400 + Math.floor(Math.random() * 400);
  const profile = mkdtempSync(join(tmpdir(), "health-screens-"));
  const proc = spawn(
    bin,
    ["--headless=new", `--remote-debugging-port=${port}`, "--no-first-run", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${profile}`, "about:blank"],
    { stdio: "ignore" },
  );
  let wsUrl: string | null = null;
  for (let i = 0; i < 100 && !wsUrl; i++) {
    try {
      const list = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
      wsUrl = list.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {
      await sleep(100);
    }
  }
  if (!wsUrl) throw new Error("Chrome did not start");
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map<number, (m: { result?: Record<string, unknown>; error?: unknown }) => void>();
  const errors: string[] = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)!(m);
      pending.delete(m.id);
    }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? "exception");
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a: { value?: string }) => a.value).join(" "));
  });
  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<Record<string, unknown>>((res, rej) => {
      const i = ++id;
      pending.set(i, (m) => (m.error ? rej(new Error(`${method}: ${JSON.stringify(m.error)}`)) : res(m.result ?? {})));
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const close = () => {
    ws.close();
    proc.kill();
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      // Chrome may still hold the profile for a moment; it is in the temp folder anyway.
    }
  };
  return { send, errors, close };
}

type Chrome = Awaited<ReturnType<typeof launchChrome>>;

function page(c: Chrome) {
  const evaluate = async <T>(expr: string): Promise<T> => {
    const r = (await c.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })) as {
      result: { value: T };
      exceptionDetails?: unknown;
    };
    if (r.exceptionDetails) throw new Error(`evaluate failed: ${expr}`);
    return r.result.value;
  };
  const waitFor = async (expr: string, what: string) => {
    for (let i = 0; i < 60; i++) {
      if (await evaluate<boolean>(expr)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${what}`);
  };
  /**
   * Click the first element matching selector whose text contains text (or the first match when text
   * is empty). Waits up to 3 s for it: a screen's data (the Dashboard's synced numbers) can arrive
   * after the tab is shown.
   */
  const click = async (selector: string, text = "") => {
    const expr = `(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.textContent.includes(${JSON.stringify(text)})); if (!el) return false; el.click(); return true; })()`;
    for (let i = 0; !(await evaluate<boolean>(expr)); i++) {
      if (i === 30) throw new Error(`Nothing to click: ${selector} "${text}"`);
      await sleep(100);
    }
    await sleep(450);
  };
  let view: Viewport = PHONE;
  /** Set the window: the phone for most captures, a computer or a phone on its side for the wide ones. */
  const resize = async (v: Viewport) => {
    view = v;
    await c.send("Emulation.setDeviceMetricsOverride", { ...v, deviceScaleFactor: v.mobile ? 2 : 1 });
    await sleep(300);
  };
  const shot = async (file: string) => {
    await evaluate("window.scrollTo(0, 0)");
    // An open drawer holds the page still: the screen as the owner sees it, not the whole page.
    const drawer = await evaluate<boolean>("document.body.classList.contains('nav-open')");
    const full = drawer ? view.height : Math.min(MAX_HEIGHT, Math.max(view.height, await evaluate<number>("document.documentElement.scrollHeight")));
    await c.send("Emulation.setDeviceMetricsOverride", { ...view, height: full, deviceScaleFactor: view.mobile ? 2 : 1 });
    await sleep(300);
    const r = (await c.send("Page.captureScreenshot", { format: "webp", quality: 85 })) as { data: string };
    writeFileSync(join(IMG, file), Buffer.from(r.data, "base64"));
    await c.send("Emulation.setDeviceMetricsOverride", { ...view, deviceScaleFactor: view.mobile ? 2 : 1 });
    await sleep(150);
  };
  return { evaluate, waitFor, click, shot, resize };
}

type Page = ReturnType<typeof page>;

// ---- What to capture ----

interface Screen {
  id: string;
  tab: string;
  title: string;
  about: string;
  /** Captured at this size instead of the phone's. */
  viewport?: Viewport;
  /** Captured from the web app (its side menu) instead of Android (its tab bar). */
  web?: true;
  go: (p: Page) => Promise<void>;
}

/**
 * A tab (2.0: Today, Food, Meal prep): the tab bar on a phone, the side menu on a wide screen.
 * Weight and activities open from the picture on Today, Settings from the gear.
 */
const tab = async (p: Page, label: string) => {
  if (await p.evaluate<boolean>("!!document.querySelector('.v-tabbar')")) return p.click(".v-tabbar button", label);
  await p.click(".sidenav-item", label);
};
const seg = (p: Page, label: string) => p.click(".v-seg button", label);
/** Back to a screen's parent when its back button is there, so each capture starts from a known place. */
const back = async (p: Page) => {
  if (await p.evaluate<boolean>(`!!document.querySelector('[aria-label^="Back to"]')`)) await p.click('[aria-label^="Back to"]');
};
const closeSheet = async (p: Page) => {
  if (await p.evaluate<boolean>("!!document.querySelector('.v-sheet-above')")) await p.click(".v-sheet-above");
};
/** A page of Settings from its menu (back to the menu first when a page is open). */
const settings = async (p: Page, label: string) => {
  if (await p.evaluate<boolean>(`!!document.querySelector('[aria-label="Back to Settings"]')`)) await p.click('[aria-label="Back to Settings"]');
  if (!(await p.evaluate<boolean>("!!document.querySelector('.v-settings-row')"))) {
    await tab(p, "Today");
    await p.click('[aria-label="Settings"]');
  }
  await p.click(".v-settings-row", label);
};
const WIDE: Viewport = { width: 1440, height: 900, mobile: false };
const LAPTOP: Viewport = { width: 1280, height: 800, mobile: false };
const TABLET: Viewport = { width: 1024, height: 768, mobile: true };

const SCREENS: Screen[] = [
  {
    id: "today-day",
    tab: "Today",
    title: "Today",
    about:
      "The ring of calories left (food and drinks against the target) beside protein, carbs and fat; tonight's portion from the meal prep plan with I ate it; the latest entry; How are you? (mood and energy, saved at the second tap); the open shopping list; eaten against burned through the day; and steps, sleep, Body Battery and resting heart rate against their usual range.",
    go: (p) => tab(p, "Today"),
  },
  {
    id: "today-week",
    tab: "Today",
    title: "7 days",
    about: "One row per day: calories against the target, steps and sleep. Choose dates opens the calendar: the second day tapped shows the range.",
    go: (p) => seg(p, "7 days"),
  },
  {
    id: "today-month",
    tab: "Today",
    title: "4 weeks",
    about: "Week by week, each opening to its days.",
    go: (p) => seg(p, "4 weeks"),
  },
  {
    id: "today-year",
    tab: "Today",
    title: "Year",
    about: "The calendar year as tiles, starting at the first food entry.",
    go: (p) => seg(p, "Year"),
  },
  {
    id: "food-day",
    tab: "Food",
    title: "Food",
    about:
      "The day's total against the target with the macros, then every entry stacked by its calories, food in orange and drinks in brown. Tap one to change its numbers (they save by themselves), its day and time, or remove it with Undo. Search finds anything logged and opens its day.",
    go: async (p) => {
      await seg(p, "Today");
      await tab(p, "Food");
    },
  },
  {
    id: "food-entry",
    tab: "Food",
    title: "An entry",
    about:
      "Calories, protein, carbs and fat save as they are typed; the day and time open the shared calendar and clock; Change for the name; Remove with Undo.",
    go: (p) => p.click(".v-stack-label"),
  },
  {
    id: "food-week",
    tab: "Food",
    title: "7 days",
    about: "Calories and macros a day; a tap opens that day.",
    go: async (p) => {
      await closeSheet(p);
      await seg(p, "7 days");
    },
  },
  {
    id: "mealprep-ready",
    tab: "Meal prep",
    title: "Ready",
    about:
      "Lunch and dinner for five days: the portion that spoils first goes first, frozen ones (the snowflake) fill the rest with the day to take them out. Tap a free meal to fill it, a planned one for its portion, hold and drag one to another day. Spare lists portions with no meal; Cook next puts a recipe on a shopping list.",
    go: async (p) => {
      await seg(p, "Day");
      await tab(p, "Meal prep");
      await seg(p, "Ready");
    },
  },
  {
    id: "mealprep-portion",
    tab: "Meal prep",
    title: "A portion",
    about:
      "In the fridge or frozen first, its macros and what it leaves for today, then I ate it (also in Food), Freeze or Thaw, Leave free and Throw away, each with Undo.",
    go: (p) => p.click(".v-meal.v-filled"),
  },
  {
    id: "mealprep-recipes",
    tab: "Meal prep",
    title: "Recipes",
    about:
      "Each recipe with what a portion holds and how long it keeps. I cooked it saves at once, 4 in the fridge and the rest frozen; Fridge or freezer moves the split with a slider.",
    go: async (p) => {
      await closeSheet(p);
      await seg(p, "Recipes");
    },
  },
  {
    id: "mealprep-shopping",
    tab: "Meal prep",
    title: "Shopping",
    about:
      "Several lists with a name, each saying how many things are left to buy; New list, then the year's spending with a bar per month and the trips, each ready to change.",
    go: (p) => seg(p, "Shopping"),
  },
  {
    id: "weight",
    tab: "Today",
    title: "Weight",
    about:
      "From the picture on Today. The month or year as a line and every weigh-in; tap one to change its kilos, day or time, or remove it. A correction wins over Garmin, also after the next sync.",
    go: async (p) => {
      await tab(p, "Today");
      await p.click('[aria-label="Your weight and activities"]');
      await seg(p, "Weight");
    },
  },
  {
    id: "activities",
    tab: "Today",
    title: "Activities",
    about: "7 days, 4 weeks or the year: each run as pace against distance, and every workout; a tap opens what the watch measured.",
    go: (p) => seg(p, "Activities"),
  },
  {
    id: "settings-menu",
    tab: "Settings",
    title: "Settings",
    about:
      "From the gear on Today: Profile, Targets, How I feel and Friends, then Connections, Sync and devices, Privacy and data, and About, each saying where it stands. A banner asks for a backup when one is due.",
    go: async (p) => {
      await back(p);
      await p.click('[aria-label="Settings"]');
    },
  },
  {
    id: "settings-targets",
    tab: "Settings",
    title: "Targets",
    about:
      "Calories, macros, steps and drinks with minus and plus, saved by themselves; then goals to choose from, sleep, runs and km a week, groceries a month among them.",
    go: (p) => settings(p, "Targets"),
  },
  {
    id: "settings-feel",
    tab: "Settings",
    title: "How I feel",
    about: "A month at a time, mood over energy for each day; tap a day to change it.",
    go: (p) => settings(p, "How I feel"),
  },
  {
    id: "settings-privacy",
    tab: "Settings",
    title: "Privacy and data",
    about:
      "What Claude may see, what was sent, and the backup: Never, Daily, Weekly or Monthly, kept in the Even account encrypted on the phone, Back up now, Restore and the password.",
    go: async (p) => {
      await back(p);
      await settings(p, "Privacy and data");
    },
  },
  {
    id: "settings-about",
    tab: "Settings",
    title: "About",
    about: "The Even logo and name, app version, build, platform and database schema.",
    go: (p) => settings(p, "About"),
  },
  {
    id: "wide-today",
    tab: "Web app",
    web: true,
    title: "Today on a computer",
    about:
      "From 52rem of page the header is one row (who and the buttons, the period, the dates) and the day two columns: the ring, tonight's portion, How are you and Shopping on the left; eaten against burned and the watch numbers on the right.",
    viewport: WIDE,
    go: (p) => tab(p, "Today"),
  },
  {
    id: "laptop-today",
    tab: "Web app",
    web: true,
    title: "Today on a laptop",
    about: "1280 by 800: the same two columns, the day above the fold.",
    viewport: LAPTOP,
    go: (p) => tab(p, "Today"),
  },
  {
    id: "tablet-today",
    tab: "Web app",
    web: true,
    title: "Today on a tablet",
    about: "1024 by 768: the menu narrows to icons and the page keeps its two columns.",
    viewport: TABLET,
    go: (p) => tab(p, "Today"),
  },
  {
    id: "wide-food",
    tab: "Web app",
    web: true,
    title: "Food on a computer",
    about: "The day's total and macros with the add panel always open on the left (no Add sheet), the entries stacked by calories on the right.",
    viewport: WIDE,
    go: (p) => tab(p, "Food"),
  },
  {
    id: "wide-mealprep",
    tab: "Web app",
    web: true,
    title: "Meal prep on a computer",
    about: "The five days run across like a week planner, lunch and dinner as rows; Spare and Cook next under them.",
    viewport: WIDE,
    go: async (p) => {
      await tab(p, "Meal prep");
      await seg(p, "Ready");
    },
  },
  {
    id: "wide-shopping",
    tab: "Web app",
    web: true,
    title: "Shopping on a computer",
    about: "The lists and the spending on the left; the one with something to buy opens beside them.",
    viewport: WIDE,
    go: (p) => seg(p, "Shopping"),
  },
  {
    id: "wide-weight",
    tab: "Web app",
    web: true,
    title: "Weight on a computer",
    about: "The line on the left, every weigh-in beside it.",
    viewport: WIDE,
    go: async (p) => {
      await p.click(".sidenav-item", "Activities and weight");
      await seg(p, "Weight");
    },
  },
  {
    id: "wide-feel",
    tab: "Web app",
    web: true,
    title: "How I feel on a computer",
    about: "Last month beside this one, so a bad week across the turn of a month reads in one look.",
    viewport: WIDE,
    go: (p) => p.click(".sidenav-item", "How I feel"),
  },
  {
    id: "wide-settings",
    tab: "Web app",
    web: true,
    title: "Settings on a computer",
    about: "The menu on the left, Targets and the overview beside it until a page is picked.",
    viewport: WIDE,
    go: (p) => p.click(".sidenav-you"),
  },
];

const THEMES = ["light", "dark"] as const;

const ANTHROPIC_STUB = `(() => {
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes("api.anthropic.com")) return real(input, init);
    const body = { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits." }, request_id: "req_demo_screens_0000000000" };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 400, headers: { "content-type": "application/json", "request-id": "req_demo_screens_0000000000" } }));
  };
})();`;

/** The screens of one target, both themes, from the Vite server at url. */
async function capture(url: string, screens: Screen[]) {
  const chrome = await launchChrome();
  try {
    await chrome.send("Runtime.enable");
    await chrome.send("Page.enable");
    // Claude is never contacted: before the app loads, any request to the Anthropic API gets the
    // "credit balance is too low" 400 a real account returned, so the chat error card can be captured.
    await chrome.send("Page.addScriptToEvaluateOnNewDocument", { source: ANTHROPIC_STUB });
    for (const theme of THEMES) {
      await chrome.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }] });
      const p = page(chrome);
      await p.resize(PHONE);
      await chrome.send("Page.navigate", { url });
      await p.waitFor("!!document.querySelector('.v-tabbar, .sidenav') && !!document.querySelector('.v-ring, .v-empty')", "the app");
      await sleep(800);
      for (const s of screens) {
        await p.resize(s.viewport ?? PHONE);
        await s.go(p);
        await p.shot(`${theme}-${s.id}.webp`);
        console.log(`  ${theme} ${s.id}`);
      }
    }
    if (chrome.errors.length) throw new Error(`The app logged errors:\n${chrome.errors.join("\n")}`);
  } finally {
    chrome.close();
  }
}

// ---- The documents ----

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const PALETTE = readFileSync(join(ROOT, "src/ui/palette.css"), "utf8");

/** Page chrome shared by both documents: the app's own palette, so the docs look like the app. */
const docHead = (title: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${PALETTE}
body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 72rem; margin: 0 auto; padding: 2rem 16px 4rem; }
h1 { margin: 0 0 0.25rem; } h2 { margin: 2.5rem 0 0.75rem; padding-top: 1rem; border-top: 1px solid var(--line); }
.muted { color: var(--muted); } a { color: var(--accent); }
nav.toc { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 1rem 0; }
nav.toc a, .themes button { border: 1px solid var(--line); border-radius: var(--radius-pill); padding: 0.3rem 0.8rem; text-decoration: none; background: var(--surface); color: var(--fg); font: inherit; cursor: pointer; }
.themes { display: flex; gap: 0.4rem; margin: 0.5rem 0 1rem; } .themes button[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: 1.5rem; align-items: start; }
figure { margin: 0; } figcaption { margin-top: 0.5rem; font-size: 0.9rem; } figcaption strong { display: block; }
.shot { display: flex; gap: 0.5rem; } .shot img { width: 100%; height: auto; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
body[data-show="light"] .shot img.dark, body[data-show="dark"] .shot img.light { display: none; }
body[data-show="both"] .grid { grid-template-columns: repeat(auto-fill, minmax(30rem, 1fr)); }
table { border-collapse: collapse; width: 100%; } th, td { text-align: left; padding: 0.45rem 0.5rem; border-bottom: 1px solid var(--line); vertical-align: top; } th { color: var(--muted); font-weight: normal; }
code { font-size: 0.9em; }
</style>
</head>`;

function indexHtml(): string {
  const tabs = [...new Set(SCREENS.map((s) => s.tab))];
  const slug = (t: string) => t.toLowerCase().replace(/\W+/g, "-");
  const components = [
    ["PageHeader", "src/ui/layout.tsx", "The sticky title row of every tab: back button or profile picture, title and subtitle, actions (sync, History, New)."],
    ["SectionHeader", "src/ui/layout.tsx", "Section headings with a link (Workouts › Your activity, Meal prep › Open)."],
    ["QuickActions", "src/ui/layout.tsx", "Log food, Log a drink, Ask Claude, Check-in on the Dashboard."],
    ["ScaleRating", "src/ui/controls.tsx", "Mood and energy, 1 to 5 in words, on the check-in."],
    ["Switch", "src/ui/controls.tsx", "On/off settings as rows: what Claude may see, the sync reminder."],
    ["MenuList", "src/ui/layout.tsx", "The Settings menu."],
    ["SubTabs", "src/ui/layout.tsx", "The views inside a Meal prep group."],
    ["Segmented", "src/ui/layout.tsx", "Day / Week / Month on the Dashboard; Food log / Meal prep."],
    ["Ring", "src/ui/charts/figures.tsx", "Calories eaten against the target and steps against the goal."],
    ["ChipGroup, RangePicker", "src/ui/controls.tsx", "Periods and filters: Alcohol periods, profile activity ranges, chart ranges."],
    ["Icon", "src/ui/icons.tsx", "Tab bar and side menu icons, the chat's attach, microphone and send buttons."],
    ["TabBar", "src/apps/android/TabBar.tsx", "Android: the five tabs at the bottom."],
    [
      "SideNav",
      "src/apps/web/SideNav.tsx",
      "Web app: the five sections in a side menu, a drawer on a phone held upright, docked on the left on a wider screen.",
    ],
    ["StatTile, Meter, BarChart, LineChart, CalendarHeatmap", "src/ui/charts/", "Numbers and charts: Dashboard tiles and charts, goals, supermarket spending."],
    ["StatusBadge, Stepper", "src/ui/controls.tsx", "States as icon and words; portion counts."],
    ["CalorieMeter, MacroSplit", "src/ui/nutrition.tsx", "Calories against the target, macro shares (Log food)."],
    ["StockSummary, PlanDays, PlanStrip, StockAlerts, BatchBar", "src/ui/mealprep/", "Meal prep stock and the tupper plan."],
  ];
  return `${docHead("Even screens")}
<body data-show="light">
<main>
<h1>Even screens</h1>
<p class="muted">Every tab and view of the Android app at phone size (390 × 844 pt), then the web app's menu and a few wide screens, captured from the app with invented demo data by <code>npm run docs:screens</code>. Colors: <a href="palette.html">the palette</a>.</p>
<div class="themes" role="group" aria-label="Theme">
  <button type="button" data-show="light" aria-pressed="true">Light</button>
  <button type="button" data-show="dark" aria-pressed="false">Dark</button>
  <button type="button" data-show="both" aria-pressed="false">Side by side</button>
</div>
<nav class="toc">${tabs.map((t) => `<a href="#${slug(t)}">${esc(t)}</a>`).join("")}<a href="#components">Components</a></nav>
<p>Five sections: <strong>Dashboard</strong>, <strong>Chat</strong>, <strong>Meal prep</strong>, <strong>Alcohol</strong>, <strong>Settings</strong>. On Android they are tabs in a bar at the bottom; the web app has a side menu instead, opened from the menu button on a phone held upright and docked on the left on a wider screen (last section). Sync and the profile sit at the top of the Dashboard.</p>
${tabs
  .map(
    (t) => `<h2 id="${slug(t)}">${esc(t)}</h2>
<div class="grid">
${SCREENS.filter((s) => s.tab === t)
  .map(
    (s) => `<figure>
  <div class="shot">${THEMES.map((th) => `<img class="${th}" src="img/${th}-${s.id}.webp" alt="${esc(`${t}: ${s.title} (${th})`)}" loading="lazy">`).join("")}</div>
  <figcaption><strong>${esc(s.title)}</strong><span class="muted">${esc(s.about)}</span></figcaption>
</figure>`,
  )
  .join("\n")}
</div>`,
  )
  .join("\n")}
<h2 id="components">Components</h2>
<p class="muted">Screens are built from the shared UI kit in <code>src/ui/</code>. Tests (<code>tests/uiLayout.test.ts</code>) keep screens from drawing their own titles, tab rows or icons.</p>
<table><thead><tr><th>Component</th><th>File</th><th>Used for</th></tr></thead><tbody>
${components.map(([n, f, u]) => `<tr><td><code>${esc(n)}</code></td><td><code>${esc(f)}</code></td><td>${esc(u)}</td></tr>`).join("\n")}
</tbody></table>
</main>
<script>
for (const b of document.querySelectorAll(".themes button")) b.addEventListener("click", () => {
  document.body.dataset.show = b.dataset.show;
  for (const x of document.querySelectorAll(".themes button")) x.setAttribute("aria-pressed", String(x === b));
});
</script>
</body>
</html>
`;
}

function paletteHtml(): string {
  const parse = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const split = PALETTE.indexOf("@media (prefers-color-scheme: dark)");
  const light = parse(PALETTE.slice(0, split));
  const dark = { ...light, ...parse(PALETTE.slice(split)) };
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a: string, b: string) => {
    if (!a.startsWith("#") || !b.startsWith("#")) return "";
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return `${((x + 0.05) / (y + 0.05)).toFixed(1)}:1`;
  };
  const roles = PALETTE.slice(PALETTE.indexOf(" * Roles"), PALETTE.indexOf(" *\n * Series"))
    .split("\n")
    .slice(1)
    .map((l) => /\*\s+--([\w-]+)\s+(.*)/.exec(l))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ name: m[1], use: m[2] }));
  const text = new Set(["fg", "muted", "accent", "good", "warning", "error"]);
  const swatch = (theme: Record<string, string>, role: string) => {
    const v = theme[role];
    const fill = v.startsWith("color-mix") ? `color-mix(${v.slice(10, -1).replace(/var\(--(\w[\w-]*)\)/g, (_, n) => theme[n])})` : v;
    return `<td><span style="display:inline-block;width:2.5rem;height:1.6rem;border-radius:6px;border:1px solid ${theme.line};background:${fill};vertical-align:middle"></span> <code>${esc(v.startsWith("color-mix") ? "mix" : v)}</code>${
      text.has(role)
        ? `<div class="muted" style="font-size:0.8rem">${ratio(v, theme.bg)} on bg · ${ratio(v, theme.surface)} on surface</div>`
        : role === "on-accent"
          ? `<div class="muted" style="font-size:0.8rem">${ratio(v, theme.accent)} on accent</div>`
          : ""
    }</td>`;
  };
  const series = Array.from({ length: 8 }, (_, i) => `series-${i + 1}`);
  return `${docHead("Even palette")}
<body>
<main>
<h1>Color palette</h1>
<p class="muted">Every color the app uses, by role, from <code>src/ui/palette.css</code>. Screens and the UI kit use these tokens only; <code>tests/palette.test.ts</code> fails the build on a literal color elsewhere and checks that every text role reaches 4.5:1 (WCAG AA) on both surfaces in both themes. <a href="index.html">Screens</a>.</p>
<h2>Roles</h2>
<table><thead><tr><th>Token</th><th>Used for</th><th>Light</th><th>Dark</th></tr></thead><tbody>
${roles.map((r) => `<tr><td><code>--${esc(r.name)}</code></td><td>${esc(r.use)}</td>${swatch(light, r.name)}${swatch(dark, r.name)}</tr>`).join("\n")}
</tbody></table>
<h2>Chart series</h2>
<p class="muted">The validated categorical palette for charts with several series, in this order. One-series charts use the accent.</p>
<table><thead><tr><th>Token</th><th>Light</th><th>Dark</th></tr></thead><tbody>
${series.map((s) => `<tr><td><code>--${s}</code></td>${swatch(light, s)}${swatch(dark, s)}</tr>`).join("\n")}
</tbody></table>
<h2>Shape</h2>
<table><tbody>
${["radius-sm", "radius", "radius-pill"].map((r) => `<tr><td><code>--${r}</code></td><td><code>${esc(light[r])}</code></td><td><span style="display:inline-block;width:4rem;height:2rem;border:1px solid var(--line);background:var(--surface);border-radius:var(--${r})"></span></td></tr>`).join("\n")}
</tbody></table>
</main>
</body>
</html>
`;
}

// ---- Run ----

/**
 * Android first (every tab at phone size, with its tab bar), then the web app (its side menu, and
 * the wide screens). One Vite server at a time: each builds its own target (vite.config.ts).
 */
async function serve(mode: "android" | "web", screens: Screen[]) {
  // A cache per mode, and every screen transformed before Chrome opens: with one shared cache the
  // web run re-optimized the Android run's dependencies and reloaded the page mid-capture, and a
  // dependency first met in a lazy screen did the same ("Failed to fetch dynamically imported module").
  const server = await createServer({
    configFile: join(ROOT, "scripts/screens/vite.config.ts"),
    mode,
    logLevel: "warn",
    cacheDir: join(ROOT, `node_modules/.vite-screens-${mode}`),
    server: { port: 5190, warmup: { clientFiles: [`./src/apps/${mode}/main.tsx`, "./src/screens/**/*.tsx", "./src/shell/*.tsx"] } },
  });
  await server.listen();
  await server.waitForRequestsIdle();
  const url = server.resolvedUrls?.local[0];
  try {
    if (!url) throw new Error("Vite did not start");
    console.log(`Capturing ${screens.length} ${mode} screens × ${THEMES.length} themes from ${url}`);
    await capture(url, screens);
  } finally {
    await server.close();
  }
}

rmSync(IMG, { recursive: true, force: true });
mkdirSync(IMG, { recursive: true });
await serve(
  "android",
  SCREENS.filter((s) => !s.web),
);
await serve(
  "web",
  SCREENS.filter((s) => s.web),
);
writeFileSync(join(OUT, "index.html"), indexHtml());
writeFileSync(join(OUT, "palette.html"), paletteHtml());
console.log(`Wrote docs/screens/index.html, docs/screens/palette.html and ${SCREENS.length * THEMES.length} captures.`);
