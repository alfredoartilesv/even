import test from "node:test";
import assert from "node:assert/strict";
import { logDrink, saveDrinkType } from "../src/domain/alcohol/alcohol";
import { deleteFood, logFood } from "../src/domain/food/food";
import { searchLogged } from "../src/domain/food/search";
import { migratedDb } from "./helpers";

const TZ = "Europe/Madrid";
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+01:00`);

test("Food search finds every word in any order, food and drinks, newest first, never removed ones", async () => {
  const { db } = await migratedDb();
  await logFood(db, {
    name: "Chicken rice bowl",
    meal: "lunch",
    calories: 640,
    proteinG: 10,
    carbsG: 20,
    fatG: 5,
    atMs: at("2026-11-20", "13:00"),
    timeZone: TZ,
  });
  const gone = await logFood(db, {
    name: "Rice and chicken soup",
    meal: "dinner",
    calories: 400,
    proteinG: 10,
    carbsG: 20,
    fatG: 5,
    atMs: at("2026-11-22", "21:00"),
    timeZone: TZ,
  });
  await deleteFood(db, gone);
  await logFood(db, { name: "Toast", meal: "breakfast", calories: 200, proteinG: 10, carbsG: 20, fatG: 5, atMs: at("2026-11-21", "08:00"), timeZone: TZ });
  const beer = await saveDrinkType(db, { name: "Test lager", volumeMl: 330, abvPercent: 5, calories: 140, price: 2 });
  await logDrink(db, { typeId: beer, count: 1, atMs: at("2026-11-23", "20:00"), timeZone: TZ });

  const hits = await searchLogged(db, "rice  CHICKEN");
  assert.deepEqual(
    hits.map((h) => [h.name, h.day]),
    [["Chicken rice bowl", "2026-11-20"]],
  );
  assert.deepEqual(
    (await searchLogged(db, "lager")).map((h) => [h.kind, h.day]),
    [["drink", "2026-11-23"]],
  );
  assert.deepEqual(await searchLogged(db, "   "), []);
  assert.deepEqual(await searchLogged(db, "100%"), [], "% is matched as written, not as a wildcard");
});
