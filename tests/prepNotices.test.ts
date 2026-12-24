import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MEAL_PREP, logBatch, saveMealPrep } from "../src/domain/mealprep/mealPrep";
import { prepNotices } from "../src/domain/mealprep/notices";
import { migratedDb } from "./helpers";

const TZ = "Europe/Madrid";
const NOW = Date.parse("2026-11-10T09:00:00+01:00");
const DAY = 86_400_000;

test("the bell lists fridge portions that go off today or tomorrow, not frozen ones or later ones", async () => {
  const { db } = await migratedDb();
  // Curry cooked 9 Nov keeps 3 days (good until 12 Nov); chili cooked 10 Nov keeps 4, and 4 of its 6 are frozen.
  const curry = await saveMealPrep(db, { ...DEFAULT_MEAL_PREP, name: "Curry", portions: 3, fridgeDays: 3, freezerDays: 90, thawHours: 24 }, NOW - DAY);
  const chili = await saveMealPrep(db, { ...DEFAULT_MEAL_PREP, name: "Chili", portions: 6, fridgeDays: 4, freezerDays: 90, thawHours: 24 }, NOW);
  await logBatch(db, { mealPrepId: curry, cookedAtMs: NOW - DAY, timeZone: TZ });
  await logBatch(db, { mealPrepId: chili, frozen: 4, cookedAtMs: NOW, timeZone: TZ });

  assert.deepEqual(await prepNotices(db, "2026-11-10"), []);
  const tomorrow = await prepNotices(db, "2026-11-11");
  assert.deepEqual(
    tomorrow.map((n) => [n.name, n.portions, n.eatBy, n.today]),
    [["Curry", 3, "2026-11-12", false]],
  );
  const onTheDay = await prepNotices(db, "2026-11-12");
  assert.deepEqual(
    onTheDay.map((n) => [n.name, n.today]),
    [["Curry", true]],
  );
  assert.notEqual(tomorrow[0].key, onTheDay[0].key, "the next day is a new notice, so the dot comes back");
});
