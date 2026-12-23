import test from "node:test";
import assert from "node:assert/strict";
import { addMove, DEFAULT_MEAL_PREP, logBatch, saveMealPrep } from "../src/domain/mealprep/mealPrep";
import { loadFivePlan, moveMeal, setSlot } from "../src/domain/mealprep/planStore";
import { migratedDb } from "./helpers";

const TZ = "Europe/Madrid";
const TODAY = "2026-11-10";
const NOW = Date.parse("2026-11-10T09:00:00+01:00");
const DAY = 86_400_000;
const opts = { today: TODAY, nowMs: NOW, timeZone: TZ };
const show = (p: Awaited<ReturnType<typeof loadFivePlan>>) =>
  p.cells.map((c) => `${c.day.slice(8)} ${c.meal[0]} ${c.kind === "planned" ? `${c.name}${c.frozen ? "*" : ""}` : c.kind}`);

async function cooked() {
  const { db } = await migratedDb();
  // Curry keeps 3 days from yesterday, chili 4 from today: curry goes first.
  const curry = await saveMealPrep(db, { ...DEFAULT_MEAL_PREP, name: "Curry", portions: 3, fridgeDays: 3, freezerDays: 90, thawHours: 24 }, NOW - DAY);
  const chili = await saveMealPrep(db, { ...DEFAULT_MEAL_PREP, name: "Chili", portions: 6, fridgeDays: 4, freezerDays: 90, thawHours: 24 }, NOW);
  await logBatch(db, { mealPrepId: curry, cookedAtMs: NOW - DAY, timeZone: TZ });
  const chiliBatch = await logBatch(db, { mealPrepId: chili, frozen: 4, cookedAtMs: NOW, timeZone: TZ });
  return { db, chiliBatch };
}

test("five-day plan: what spoils first goes first, frozen fill the rest with a day to thaw, the rest is empty", async () => {
  const { db } = await cooked();
  const p = await loadFivePlan(db, opts);
  assert.deepEqual(show(p), [
    "10 l Curry",
    "10 d Curry",
    "11 l Curry",
    "11 d Chili",
    "12 l Chili",
    "12 d Chili*",
    "13 l Chili*",
    "13 d Chili*",
    "14 l Chili*",
    "14 d empty",
  ]);
  assert.deepEqual(
    p.thaw.map((t) => [t.day, t.forDay, t.portions]),
    [
      ["2026-11-11", "2026-11-12", 1],
      ["2026-11-12", "2026-11-13", 2],
      ["2026-11-13", "2026-11-14", 1],
    ],
  );
  assert.deepEqual(p.spare, []);
});

test("leaving a meal free moves the rest on, and the last portion becomes spare; Undo puts it back", async () => {
  const { db } = await cooked();
  const before = await setSlot(db, TODAY, "lunch", { state: "free", batchId: null }, NOW);
  const p = await loadFivePlan(db, opts);
  assert.equal(show(p)[0], "10 l free");
  assert.equal(show(p)[9], "14 d Chili*");
  await setSlot(db, TODAY, "lunch", before, NOW);
  assert.equal(show(await loadFivePlan(db, opts))[0], "10 l Curry");
});

test("a portion eaten today marks lunch eaten, and dragging swaps two meals until undone", async () => {
  const { db, chiliBatch } = await cooked();
  await addMove(db, { batchId: chiliBatch, kind: "eat", portions: 1, atMs: NOW + 4 * 3_600_000, timeZone: TZ });
  let p = await loadFivePlan(db, { ...opts, nowMs: NOW + 5 * 3_600_000 });
  assert.equal(show(p)[0], "10 l eaten");
  assert.equal(show(p)[1], "10 d Curry");

  const undo = await moveMeal(db, p, { day: TODAY, meal: "dinner" }, { day: "2026-11-12", meal: "lunch" }, NOW);
  p = await loadFivePlan(db, { ...opts, nowMs: NOW + 5 * 3_600_000 });
  assert.equal(show(p)[1], "10 d Chili");
  assert.equal(p.cells[4].pinned, true);
  assert.equal(show(p)[4], "12 l Curry");
  await undo();
  p = await loadFivePlan(db, { ...opts, nowMs: NOW + 5 * 3_600_000 });
  assert.equal(show(p)[1], "10 d Curry");
});
