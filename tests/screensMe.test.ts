import { layout, mount, demoDb, h, clickAround, click, find, settle, waitForText, clockAt } from "./dom";
import test from "node:test";
import assert from "node:assert/strict";
import { MeHome } from "../src/screens/me/MeHome";
import { MeScreen } from "../src/screens/me/MeScreen";
import { FeelScreen } from "../src/screens/feel/FeelScreen";
import { TargetsPage } from "../src/screens/me/TargetsPage";

const noop = () => {};

for (const kind of ["phone", "desk"] as const) {
  test(`Activities and weight on the ${kind}: every view and panel opens`, async () => {
    layout(kind);
    const db = await demoDb();
    const m = await mount(h(MeHome, { db, version: 0, accountName: "Sam", onBack: noop, onChanged: noop }));
    assert.ok(m.text().length > 20);
    await clickAround(m);
    await m.unmount();
  });

  test(`How I feel on the ${kind} shows the days and opens each one`, async () => {
    layout(kind);
    const db = await demoDb();
    const m = await mount(h(FeelScreen, { db, version: 0, onBack: noop, onChanged: noop }));
    assert.ok(m.text().length > 20);
    await clickAround(m);
    await m.unmount();
  });

  test(`Targets on the ${kind} shows each target and how the last weeks went`, async () => {
    layout(kind);
    const db = await demoDb();
    const m = await mount(h(TargetsPage, { db, version: 0, goals: null, onChanged: noop }));
    assert.match(m.text(), /2,300|Calories|kcal/);
    await clickAround(m);
    await m.unmount();
  });
}

test("the activity and goals views open on their own", async () => {
  layout("phone");
  const db = await demoDb();
  for (const only of ["activity", "goals"] as const) {
    const m = await mount(h(MeScreen, { db, version: 0, onEditProfile: noop, onChanged: noop, only, view: only }));
    assert.ok(m.text().length > 10);
    await clickAround(m, undefined, 30);
    await m.unmount();
  }
});

test("How I feel is a tab beside Activities and Weight, under the page's own header", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(h(MeHome, { db, version: 0, accountName: "Sam", onBack: noop, onChanged: noop }));
  assert.deepEqual(
    [...m.el.querySelectorAll(".v-seg button")].slice(0, 3).map((b) => b.textContent),
    ["Activities", "How I feel", "Weight"],
    "How I feel in the middle, Weight last (the owner's order)",
  );
  await click(find(m.el, "How I feel"));
  assert.match(m.text(), /Mood|mood/);
  assert.equal(m.el.querySelectorAll(".v-page").length, 1, "one page, not a page inside a page");
  await m.unmount();
});

test("a run picked from the list opens under the chart, alone; hiding it brings the list back", async () => {
  const back = clockAt("2026-06-17"); // mid-year: the demo year has months of runs
  layout("phone");
  const db = await demoDb();
  const m = await mount(h(MeHome, { db, version: 0, accountName: "Sam", onBack: noop, onChanged: noop }));
  await click(find(m.el, "Activities")); // the tab is remembered from the test before
  assert.ok(await waitForText(m, /Run, /), "the demo has runs");
  const row = m.el.querySelector<HTMLButtonElement>(".v-run-row")!;
  await click(row);
  const card = m.el.querySelector('[aria-label="The run"]')!;
  assert.ok(card.closest('[aria-label="Runs"]'), "in the chart's own section, right under it");
  assert.equal(m.el.querySelectorAll(".v-run-row").length, 0, "only the picked run shows");
  await click(m.el.querySelector<HTMLElement>('[aria-label="Hide the run"]')!);
  assert.ok(m.el.querySelectorAll(".v-run-row").length > 0, "the list is back");
  await m.unmount();
  back();
});

test("Activities, every way to pick a run: a dot, another dot, the same dot, the chart, a month, the period", async () => {
  const back = clockAt("2026-06-17"); // mid-year: the demo year has months of runs
  layout("phone");
  // As Android's WebView: a smooth scrollIntoView returns a Promise. Returned from an effect it crashed the page (30 Dec 2026).
  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = (() => Promise.resolve()) as never;
  const db = await demoDb();
  const m = await mount(h(MeHome, { db, version: 0, accountName: "Sam", onBack: noop, onChanged: noop }));
  await click(find(m.el, "Activities"));
  assert.ok(await waitForText(m, /Run, /));
  const dots = () => [...m.el.querySelectorAll<SVGGElement>('[aria-label="Runs"] g[role="button"]')];
  const card = () => m.el.querySelector('[aria-label="The run"]');
  const line = () => m.el.querySelector('[aria-label="Runs"] svg line[y1="0"]');
  const pressed = () => dots().filter((d) => d.getAttribute("aria-pressed") === "true");
  assert.ok(dots().length > 3, "the demo year has runs");
  assert.equal(card(), null);
  assert.equal(line(), null, "no line until a run is picked");

  // A dot: its card under the chart, its line, the list aside.
  const [a, b] = [dots()[0]!, dots()[dots().length - 1]!];
  await click(a);
  assert.ok(card()?.closest('[aria-label="Runs"]'), "the card sits in the chart's section");
  assert.equal(pressed().length, 1);
  const ax = line()!.getAttribute("x1");
  assert.equal(ax, a.querySelector("circle")!.getAttribute("cx"), "the line runs through the picked dot");
  assert.equal(m.el.querySelectorAll(".v-run-row").length, 0, "only the picked run shows");

  // Another dot: one card, one ring, the line moves.
  const first = card()!.textContent;
  await click(b);
  assert.equal(m.el.querySelectorAll('[aria-label="The run"]').length, 1);
  assert.notEqual(card()!.textContent, first, "the other run's figures");
  assert.equal(pressed().length, 1);
  assert.equal(
    pressed()[0],
    dots().find((d) => d.getAttribute("aria-label") === b.getAttribute("aria-label")),
  );
  assert.equal(line()!.getAttribute("x1"), b.querySelector("circle")!.getAttribute("cx"));

  // The same dot again closes it, the list comes back.
  await click(pressed()[0]!);
  assert.equal(card(), null);
  assert.equal(line(), null);
  assert.ok(m.el.querySelectorAll(".v-run-row").length > 0);

  // The chart's empty space closes it too.
  await click(dots()[1]!);
  await click(m.el.querySelector('[aria-label="Runs"] svg rect')!);
  assert.equal(card(), null, "a tap beside the dots closes the run");

  // A month in the legend: a run of another month closes, one of that month stays.
  await click(dots()[0]!);
  const months = [...m.el.querySelectorAll<HTMLButtonElement>(".v-legend-btn")];
  assert.ok(months.length > 1, "the demo year spans months");
  const openMonth = card()!.textContent;
  const other = months.find((btn) => !(openMonth ?? "").includes(btn.textContent ?? "§"))!;
  await click(other);
  assert.equal(card(), null, "the picked run is not in that month");
  await click(other); // back to every month

  // A new period clears the pick.
  await click(dots()[0]!);
  await click(find(m.el, "4 weeks"));
  await settle(10);
  assert.equal(card(), null, "a new period starts with no pick");
  await m.unmount();
  back();
  Element.prototype.scrollIntoView = scroll;
});

test("Activities keeps its chart shades and parts the month list with a different hue a month", async () => {
  const back = clockAt("2026-06-17"); // mid-year: the demo year has months of runs
  layout("phone");
  const { monthShade, monthTone, WEEK_TONE, TONE } = await import("../src/screens/me/runParts");
  const year = Array.from({ length: 12 }, (_, i) => monthTone(`2026-${String(i + 1).padStart(2, "0")}-15`));
  assert.equal(new Set(year).size, 12, "twelve months, twelve hues in the list");
  assert.equal(monthTone("2025-01-03"), monthTone("2026-01-20"), "a month keeps its hue from year to year");
  assert.match(monthShade(0, 3), /var\(--v-meal-prep\)/, "the chart's oldest month is amber");
  assert.equal(monthShade(0, 1), monthShade(2, 3), "a single month, like the latest, is the app's blue");
  assert.equal(new Set(WEEK_TONE).size, 4);
  assert.equal(new Set(TONE).size, 3);
  const db = await demoDb();
  const m = await mount(h(MeHome, { db, version: 0, accountName: "Sam", onBack: noop, onChanged: noop }));
  await click(find(m.el, "Activities"));
  assert.ok(await waitForText(m, /Run, /));
  const bars = [...m.el.querySelectorAll<HTMLElement>(".v-run-month")].map((s) => s.style.getPropertyValue("--tone"));
  assert.ok(bars.length > 0 && bars.every(Boolean), "every month in the list has its bar");
  assert.ok(
    bars.every((c, i) => i === 0 || c !== bars[i - 1]),
    "neighbouring months never alike",
  );
  await m.unmount();
  back();
});
