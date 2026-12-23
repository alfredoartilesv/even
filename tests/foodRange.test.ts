import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeRange, type RangeItem } from "../src/domain/food/rangeSummary";

const item = (over: Partial<RangeItem>): RangeItem => ({
  id: Math.random().toString(36),
  kind: "lunch",
  name: "Soup",
  kcal: 100,
  proteinG: 5,
  price: null,
  day: "2026-12-01",
  atMs: 0,
  ...over,
});
const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);

test("calories a day by meal are averaged over every day shown, in the canvas's meal order", () => {
  const s = summarizeRange([item({ kind: "dinner", kcal: 700 }), item({ kind: "breakfast", kcal: 1400 })], days.slice(0, 7), false);
  assert.deepEqual(
    s.byMeal.map((m) => [m.kind, m.perDay]),
    [
      ["breakfast", 200],
      ["dinner", 100],
    ],
  );
});

test("what added the most counts a food under its base name, biggest first", () => {
  const s = summarizeRange(
    [item({ name: "Taco (txuleta)", kcal: 300 }), item({ name: "Taco, two", kcal: 300, day: "2026-12-03" }), item({ name: "Apple", kcal: 80 })],
    days.slice(0, 7),
    false,
  );
  assert.equal(s.top[0].name, "Taco");
  assert.equal(s.top[0].times, 2);
  assert.equal(s.top[0].last, "2026-12-03");
  assert.equal(s.top[1].name, "Apple");
});

test("drinks go per day in 7 days and per week in 4 weeks, with the days without", () => {
  const xs = [item({ kind: "drink", name: "Beer", price: 2, day: "2026-12-02" }), item({ kind: "drink", name: "Beer", price: 3, day: "2026-12-09" })];
  const week = summarizeRange(xs, days.slice(0, 7), false);
  assert.deepEqual(week.drinks, [{ from: "2026-12-02", to: "2026-12-02", count: 1, spent: 2 }]);
  assert.equal(week.daysWithout, 6);
  const month = summarizeRange(xs, days, true);
  assert.deepEqual(
    month.drinks.map((d) => [d.from, d.count, d.spent]),
    [
      ["2026-12-01", 1, 2],
      ["2026-12-08", 1, 3],
    ],
  );
});
