import { layout, mount, demoDb, h, clickAround, click, find, waitForText } from "./dom";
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
});
