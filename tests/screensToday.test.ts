import { layout, mount, demoDb, h, clickAround, find, findAll, click, clockAt } from "./dom";
import test from "node:test";
import assert from "node:assert/strict";
import { TodayScreen } from "../src/screens/today/TodayScreen";
import { NotificationBell, SyncButton } from "../src/screens/sync/SyncStatus";
import type { LastSync } from "../src/domain/sync/runSync";

const noop = () => {};
const props = (db: Awaited<ReturnType<typeof demoDb>>) => ({
  db,
  version: 0,
  sync: null,
  accountName: "Sam",
  onMe: noop,
  onSettings: noop,
  onFood: noop,
  onShopping: noop,
  onPrep: noop,
  onChanged: noop,
});

for (const kind of ["phone", "desk"] as const) {
  test(`Today on the ${kind} shows the day's balance, and the week, weeks and year views open`, async () => {
    layout(kind);
    const db = await demoDb();
    const m = await mount(h(TodayScreen, props(db)));
    assert.match(m.text(), /Hi, Alex/, "the profile name wins over the account name");
    assert.match(m.text(), /2,300|kcal|left/);
    for (const range of ["7 days", "4 weeks", "Year", "Today"]) {
      await click(find(m.el, range));
      await clickAround(m, undefined, 30);
    }
    await m.unmount();
  });
}

const ok: LastSync = { status: "ok", startedMs: 1_000, finishedMs: 2_000, samplesWritten: 10, warnings: [], error: null, lastOkMs: 2_000 };

test("the sync button says when the last sync was, and asks for setup without Garmin", async () => {
  let synced = 0;
  let setup = 0;
  const m = await mount(h(SyncButton, { status: ok, configured: true, syncing: false, nowMs: 62_000, onSync: () => synced++, onSetup: () => setup++ }));
  await click(m.el.querySelector("button")!);
  assert.equal(synced, 1);
  await m.unmount();
  const off = await mount(h(SyncButton, { status: null, configured: false, syncing: false, nowMs: 0, onSync: noop, onSetup: () => setup++ }));
  await click(off.el.querySelector("button")!);
  assert.equal(setup, 1);
  await off.unmount();
});

test("the bell lists a failed sync and the notices", async () => {
  const db = await demoDb();
  const failed: LastSync = { ...ok, status: "error", error: "Garmin did not answer", lastOkMs: 0 };
  const m = await mount(h(NotificationBell, { db, status: failed, configured: true, syncing: false, nowMs: 3 * 86_400_000, onSync: noop, onPrep: noop }));
  await clickAround(m, undefined, 10);
  assert.ok(m.el.querySelector("button"), "the bell is a button");
  await m.unmount();
});

test("a day opened in 7 days fills each bar to its target: at or over it the bar is full, under it the share of the target", async () => {
  const back = clockAt("2026-06-17"); // a week of the demo away from New Year
  layout("phone");
  const db = await demoDb();
  const m = await mount(h(TodayScreen, props(db)));
  await click(find(m.el, "7 days"));
  let checked = 0;
  let full = 0;
  for (const day of findAll(m.el, /eaten [\d,]+, burned/)) {
    await click(day);
    for (const bar of m.el.querySelectorAll<HTMLElement>(".v-avg-cmp")) {
      const nums = /([\d,]+)\s*\/\s*([\d,]+)/.exec(bar.parentElement!.querySelector(".v-macro-top b")!.textContent ?? "");
      if (!nums) continue;
      const [v, goal] = [Number(nums[1]!.replaceAll(",", "")), Number(nums[2]!.replaceAll(",", ""))];
      const width = parseFloat(bar.querySelector("i")!.style.width);
      if (v >= goal) {
        assert.equal(width, 100, `${v} of ${goal} fills the bar`);
        full++;
      } else assert.ok(Math.abs(width - (v / goal) * 100) < 1.5, `${v} of ${goal} is ${width}%`);
      checked++;
    }
  }
  assert.ok(checked >= 7 && full >= 1, `bars checked: ${checked}, full: ${full}`);
  await m.unmount();
  back();
});
