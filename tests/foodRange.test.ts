import assert from "node:assert/strict";
import { test } from "node:test";
import { drinkWeeks, summarizeRange, type RangeItem } from "../src/domain/food/rangeSummary";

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
  assert.deepEqual(week.drinks, [{ from: "2026-12-02", to: "2026-12-02", days: 1, count: 1, spent: 2 }]);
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

test("a year reads month by month, a day's average each, drinks month by month too", () => {
  const year = [...Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`), ...days];
  const s = summarizeRange(
    [item({ day: "2026-11-10", kcal: 3000 }), item({ day: "2026-12-02", kcal: 1400 }), item({ kind: "drink", day: "2026-12-03", kcal: 150 })],
    year,
    true,
    true,
  );
  assert.deepEqual(
    s.weeks.map((w) => [w.from, w.to, w.perDay]),
    [
      ["2026-11-01", "2026-11-30", 100],
      ["2026-12-01", "2026-12-14", (1400 + 150) / 14],
    ],
  );
  assert.deepEqual(
    s.drinks.map((d) => [d.from, d.days, d.count]),
    [
      ["2026-11-01", 30, 0],
      ["2026-12-01", 14, 1],
    ],
  );
});

test("the average on top counts drinks as the rows do, so it is the mean of the weeks", () => {
  const xs = [
    item({ kcal: 7000, day: "2026-12-02" }),
    item({ kcal: 8400, day: "2026-12-10" }),
    item({ kind: "drink", kcal: 1400, day: "2026-12-05" }),
    item({ kind: "drink", kcal: 700, day: "2026-12-12" }),
  ];
  const s = summarizeRange(xs, days, true);
  assert.equal(s.perDay, 1250);
  assert.equal(s.drinksPerDay, 150);
  assert.equal(s.perDay, s.weeks.reduce((a, w) => a + w.perDay, 0) / s.weeks.length);
});

test("a month's drinks go Monday to Sunday, cut at the month's edges, each against its share of the weekly limit", () => {
  // July 2026 starts on a Wednesday: 1-5, 6-12, 13-19, 20-26, 27-31.
  const july = Array.from({ length: 31 }, (_, i) => `2026-07-${String(i + 1).padStart(2, "0")}`);
  const drink = (day: string) => item({ kind: "drink", name: "Beer", day, price: 2.5 });
  const items = [...Array(3)].map(() => drink("2026-07-04")).concat([...Array(8)].map(() => drink("2026-07-08")));
  const w = drinkWeeks(items, july, 7);
  assert.deepEqual(
    w.map((x) => [x.from.slice(8), x.to.slice(8), x.count, x.limit, x.over]),
    [
      ["01", "05", 3, 5, 0],
      ["06", "12", 8, 7, 1],
      ["13", "19", 0, 7, 0],
      ["20", "26", 0, 7, 0],
      ["27", "31", 0, 5, 0],
    ],
  );
  assert.equal(w[1].spent, 20);
  assert.ok(drinkWeeks(items, july, null).every((x) => x.limit === null && x.over === 0));
});
