import { layout, mount, demoDb, h, clickAround, find, click, type } from "./dom";
import test from "node:test";
import assert from "node:assert/strict";
import { FoodHome } from "../src/screens/food/FoodHome";
import { AddFood } from "../src/screens/food/AddFood";
import { dayFood } from "../src/domain/food/food";
import { localDay } from "../src/core/tz";

const noop = () => {};

test("Food on the phone shows the day's meals, and its ranges and panels open", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(h(FoodHome, { db, version: 0, onChanged: noop }));
  // The demo logs only the meals whose time has passed: just after midnight the day is still empty.
  assert.match(m.text(), /Greek yogurt, oats and berries|Nothing logged yet/);
  // "left" shows only while the day is under its target, and the demo day is past it by the evening.
  if (/Greek yogurt/.test(m.text())) assert.match(m.text(), /Target [\d,]+/);
  for (const range of ["7 days", "4 weeks", "Year", "Day"]) {
    await click(find(m.el, range));
    await clickAround(m);
  }
  await m.unmount();
});

test("Food on a computer lays out the week, the weeks and the year as desk cards", async () => {
  layout("desk");
  const db = await demoDb();
  const m = await mount(h(FoodHome, { db, version: 0, onChanged: noop }));
  for (const range of ["7 days", "4 weeks", "Year"]) {
    await click(find(m.el, range));
    assert.ok(m.el.querySelector(".desk-card, [class*=desk]"), `${range} has desk cards`);
    await clickAround(m);
  }
  await m.unmount();
});

test("Add food finds a saved meal by name and logs it on the day", async () => {
  layout("phone");
  const db = await demoDb();
  const day = localDay(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  const before = (await dayFood(db, day)).length;
  let done = "";
  const m = await mount(h(AddFood, { db, day, onDone: (t: string) => void (done = t) }));
  const input = m.el.querySelector("input")!;
  await type(input, "chicken");
  assert.match(m.text(), /Chicken/i);
  await clickAround(m, /delete|remove/i, 8);
  const after = (await dayFood(db, day)).length;
  assert.ok(after > before || done !== "", "something was logged");
  await m.unmount();
});
