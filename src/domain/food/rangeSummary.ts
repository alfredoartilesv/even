/**
 * Food over 7 days or 4 weeks, as the canvas draws it (boards FoodWeek and FoodMonth): calories a
 * day by meal, week by week, the drinks against the weekly limit and what added the most. Pure: the
 * screen hands it the entries and drinks of the days shown.
 */

export type MealKind = "breakfast" | "prep" | "lunch" | "snack" | "dinner" | "other" | "drink";

/** The order the canvas lists meals in, and their names there. */
export const MEAL_ORDER: MealKind[] = ["breakfast", "prep", "lunch", "snack", "dinner", "other", "drink"];
export const MEAL_NAME: Record<MealKind, string> = {
  breakfast: "Breakfast",
  prep: "Meal prep",
  lunch: "Lunch",
  snack: "Snacks",
  dinner: "Dinner",
  other: "Other",
  drink: "Drinks",
};

export interface RangeItem {
  id: string;
  kind: MealKind;
  name: string;
  kcal: number;
  proteinG: number | null;
  price: number | null;
  day: string;
  atMs: number;
}

export interface TopFood {
  key: string;
  name: string;
  kcal: number;
  times: number;
  share: number;
  proteinEach: number | null;
  drink: boolean;
  spent: number | null;
  last: string;
  /** Newest first, at most 8: each opens its day. */
  each: RangeItem[];
}

export interface RangeSummary {
  /** Calories a day, food and drinks, averaged over the days shown: what the target and the rows below are measured on. */
  perDay: number;
  /** The drinks' part of perDay. */
  drinksPerDay: number;
  /** Calories a day by meal, averaged over the days shown, in MEAL_ORDER. */
  byMeal: { kind: MealKind; perDay: number }[];
  /** 4 weeks: each week's calories a day, split by meal. */
  weeks: { from: string; to: string; perDay: number; byMeal: { kind: MealKind; perDay: number }[] }[];
  /** Drinks per day (7 days) or per week (4 weeks): how many and what they cost. */
  drinks: { from: string; to: string; days: number; count: number; spent: number }[];
  daysWithout: number;
  drinkKcal: number;
  top: TopFood[];
}

/** A food's name for adding up: "Taco (txuleta), 2" counts as "Taco". */
export const baseName = (n: string) =>
  n
    .replace(/\s*\(.*$/, "")
    .split(",")[0]
    .trim();

/** Rows by week (4 weeks and longer ranges) or by calendar month (Year, the canvas's board FoodYear). */
export function summarizeRange(items: RangeItem[], days: string[], weekly: boolean, byMonth = false): RangeSummary {
  const n = Math.max(1, days.length);
  const perKind = (xs: RangeItem[], nd: number) =>
    MEAL_ORDER.map((kind) => ({ kind, perDay: xs.filter((x) => x.kind === kind).reduce((a, x) => a + x.kcal, 0) / nd })).filter((m) => m.perDay > 0);
  const row = (ds: string[]) => {
    const xs = items.filter((x) => x.day >= ds[0] && x.day <= ds[ds.length - 1]);
    return { from: ds[0], to: ds[ds.length - 1], perDay: xs.reduce((a, x) => a + x.kcal, 0) / ds.length, byMeal: perKind(xs, ds.length) };
  };
  const sevens: string[][] = [];
  for (let i = 0; i < days.length; i += 7) sevens.push(days.slice(i, i + 7));
  const months = new Map<string, string[]>();
  for (const d of days) months.set(d.slice(0, 7), [...(months.get(d.slice(0, 7)) ?? []), d]);
  const weeks: RangeSummary["weeks"] = (byMonth ? [...months.values()] : sevens).map(row);
  const drinkItems = items.filter((x) => x.kind === "drink");
  // A year's drinks go month by month as its food does (the owner's call, 24 Dec 2026); the screen scales the weekly limit to each month.
  const drinks = weekly
    ? (byMonth ? [...months.values()] : sevens).map((ds) => {
        const xs = drinkItems.filter((x) => x.day >= ds[0] && x.day <= ds[ds.length - 1]);
        return { from: ds[0], to: ds[ds.length - 1], days: ds.length, count: xs.length, spent: xs.reduce((a, x) => a + (x.price ?? 0), 0) };
      })
    : days
        .map((d) => {
          const xs = drinkItems.filter((x) => x.day === d);
          return { from: d, to: d, days: 1, count: xs.length, spent: xs.reduce((a, x) => a + (x.price ?? 0), 0) };
        })
        .filter((x) => x.count > 0);
  const total = Math.max(
    1,
    items.reduce((a, x) => a + x.kcal, 0),
  );
  const groups = new Map<string, RangeItem[]>();
  for (const x of items) {
    const key = baseName(x.name).toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  const top = [...groups.entries()]
    .map(([key, xs]): TopFood => {
      const kcal = xs.reduce((a, x) => a + x.kcal, 0);
      const drink = xs.every((x) => x.kind === "drink");
      const prot = xs.filter((x) => x.proteinG !== null);
      return {
        key,
        name: baseName(xs[0].name),
        kcal,
        times: xs.length,
        share: kcal / total,
        proteinEach: prot.length ? prot.reduce((a, x) => a + x.proteinG!, 0) / xs.length : null,
        drink,
        spent: drink && xs.every((x) => x.price !== null) ? xs.reduce((a, x) => a + x.price!, 0) : null,
        last: xs[xs.length - 1].day,
        each: [...xs].reverse().slice(0, 8),
      };
    })
    .sort((a, b) => b.kcal - a.kcal);
  const drinkDays = new Set(drinkItems.map((x) => x.day));
  const drinkKcal = drinkItems.reduce((a, x) => a + x.kcal, 0);
  return {
    perDay: items.reduce((a, x) => a + x.kcal, 0) / n,
    drinksPerDay: drinkKcal / n,
    byMeal: perKind(items, n),
    weeks,
    drinks,
    daysWithout: days.filter((d) => !drinkDays.has(d)).length,
    drinkKcal,
    top,
  };
}

export interface DrinkWeek {
  from: string;
  to: string;
  days: number;
  count: number;
  spent: number;
  /** The weekly limit for these days: the whole limit for a full week, its share for a week cut by the month's edge. Null with no limit. */
  limit: number | null;
  /** Drinks past that limit, 0 when within it. */
  over: number;
}

/**
 * A month's drinks week by week, Monday to Sunday, cut at the month's first and last day, each
 * against the weekly limit (the owner, 25 Dec 2026: tap a month in Year and see its weeks, how
 * much was drunk and how far over the week it went).
 */
export function drinkWeeks(items: RangeItem[], days: string[], weeklyLimit: number | null): DrinkWeek[] {
  const weeks: string[][] = [];
  for (const d of days) {
    const monday = new Date(`${d}T00:00:00Z`).getUTCDay() === 1;
    if (!weeks.length || monday) weeks.push([d]);
    else weeks[weeks.length - 1].push(d);
  }
  return weeks.map((ds) => {
    const xs = items.filter((x) => x.kind === "drink" && x.day >= ds[0] && x.day <= ds[ds.length - 1]);
    const limit = weeklyLimit === null ? null : (weeklyLimit * ds.length) / 7;
    return {
      from: ds[0],
      to: ds[ds.length - 1],
      days: ds.length,
      count: xs.length,
      spent: xs.reduce((a, x) => a + (x.price ?? 0), 0),
      limit,
      over: limit === null ? 0 : Math.max(0, Math.round((xs.length - limit) * 10) / 10),
    };
  });
}
