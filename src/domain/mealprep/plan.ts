import { addDays, localDay } from "../../core/tz.js";
import type { BatchInfo, BatchStock, ThawAdvice } from "./stock.js";

/**
 * The five-day meal prep plan (2.0, Meal prep > Ready): lunch and dinner for today and the next
 * four days. Pure: ./planStore.ts loads the stock and the owner's changes and calls planFiveDays.
 *
 * - The portion that spoils first goes first. Frozen portions fill the rest, each with the day to
 *   take it out of the freezer.
 * - The owner can put a portion on a meal by hand (dragged or picked: "pinned") or leave a meal
 *   free. Pinned meals are served first, then the planner fills the others in order.
 * - Meals already eaten today (portions eaten that day) show as eaten, lunch first.
 * - What does not fit in the five days is "spare".
 */

export type PlanMeal = "lunch" | "dinner";
export const PLAN_MEALS: PlanMeal[] = ["lunch", "dinner"];
export const PLAN_DAYS = 5;

/** The owner's change to one meal (table meal_plan_slots). */
export interface SlotChange {
  day: string;
  meal: PlanMeal;
  state: "pinned" | "free";
  batchId: string | null;
}

export interface PlanCell {
  day: string;
  meal: PlanMeal;
  /** planned: a portion is on it. free: left free by the owner. eaten: already had. empty: nothing to put. */
  kind: "planned" | "free" | "eaten" | "empty";
  batchId: string | null;
  name: string | null;
  /** The portion is in the freezer now (the snowflake), and the day to take it out. */
  frozen: boolean;
  thawDay: string | null;
  /** The thaw day was already past: take it out now, it will be ready late. */
  late: boolean;
  /** Last day a fridge portion is good to eat. */
  eatBy: string | null;
  /** Put there by the owner. */
  pinned: boolean;
}

export interface SparePortion {
  batchId: string;
  name: string;
  portions: number;
  frozen: boolean;
  /** Fridge: last good day. Freezer: best before. */
  until: string;
}

export interface FivePlan {
  days: string[];
  cells: PlanCell[];
  spare: SparePortion[];
  thaw: ThawAdvice[];
}

export interface FivePlanOptions {
  today: string;
  nowMs: number;
  timeZone: string;
  /** Prep portions eaten on each day (moves of kind eat): those meals show as eaten. */
  eaten?: Map<string, number>;
  days?: number;
}

const slotKey = (day: string, meal: PlanMeal) => `${day}:${meal}`;
export const slotId = slotKey;

type FLot = { batch: BatchInfo; portions: number; readyDay: string; eatBy: string };
type ZLot = { batch: BatchInfo; portions: number; bestBefore: string };

const thawDays = (thawHours: number) => Math.ceil(thawHours / 24);

export function planFiveDays(stocks: BatchStock[], changes: SlotChange[], opts: FivePlanOptions): FivePlan {
  const n = opts.days ?? PLAN_DAYS;
  const days = Array.from({ length: n }, (_, i) => addDays(opts.today, i));
  const fridge: FLot[] = [];
  const freezer: ZLot[] = [];
  for (const s of stocks) {
    for (const l of s.fridge) {
      const readyDay = l.readyAtMs <= opts.nowMs ? opts.today : localDay(l.readyAtMs, opts.timeZone);
      if (l.eatBy >= opts.today) fridge.push({ batch: s.batch, portions: l.portions, readyDay, eatBy: l.eatBy });
    }
    for (const l of s.freezer) freezer.push({ batch: s.batch, portions: l.portions, bestBefore: l.bestBefore });
  }
  fridge.sort((a, b) => (a.eatBy < b.eatBy ? -1 : a.eatBy > b.eatBy ? 1 : 0));
  freezer.sort((a, b) => (a.bestBefore < b.bestBefore ? -1 : a.bestBefore > b.bestBefore ? 1 : 0));

  const byKey = new Map(changes.map((c) => [slotKey(c.day, c.meal), c]));
  const cells = new Map<string, PlanCell>();
  const blank = (day: string, meal: PlanMeal, kind: PlanCell["kind"]): PlanCell => ({
    day,
    meal,
    kind,
    batchId: null,
    name: null,
    frozen: false,
    thawDay: null,
    late: false,
    eatBy: null,
    pinned: false,
  });

  // Eaten first: they took their portions already.
  for (const day of days) {
    let had = opts.eaten?.get(day) ?? 0;
    for (const meal of PLAN_MEALS) {
      if (had > 0) {
        cells.set(slotKey(day, meal), blank(day, meal, "eaten"));
        had--;
      }
    }
  }

  /** Take one portion for a day: from the fridge (spoils first), else the freezer (oldest first). */
  const takeFor = (day: string, batchId: string | null): PlanCell | null => {
    const f = fridge.find((l) => l.portions > 0 && l.readyDay <= day && l.eatBy >= day && (batchId === null || l.batch.id === batchId));
    if (f) {
      f.portions--;
      return { ...blank(day, "lunch", "planned"), batchId: f.batch.id, name: f.batch.name, eatBy: f.eatBy };
    }
    const z = freezer.find((l) => l.portions > 0 && (batchId === null || l.batch.id === batchId));
    if (z) {
      z.portions--;
      const ideal = addDays(day, -thawDays(z.batch.thawHours));
      const late = ideal < opts.today;
      return { ...blank(day, "lunch", "planned"), batchId: z.batch.id, name: z.batch.name, frozen: true, thawDay: late ? opts.today : ideal, late };
    }
    return null;
  };

  // The owner's choices next, in day order.
  for (const day of days) {
    for (const meal of PLAN_MEALS) {
      const k = slotKey(day, meal);
      const c = byKey.get(k);
      if (cells.has(k) || !c) continue;
      if (c.state === "free") cells.set(k, blank(day, meal, "free"));
      else {
        const got = takeFor(day, c.batchId);
        // A pinned portion that is no longer there (eaten, thrown away): the planner fills the meal.
        if (got) cells.set(k, { ...got, meal, pinned: true });
      }
    }
  }

  // Then the planner, meal by meal.
  for (const day of days) {
    for (const meal of PLAN_MEALS) {
      const k = slotKey(day, meal);
      if (cells.has(k)) continue;
      const got = takeFor(day, null);
      cells.set(k, got ? { ...got, meal } : blank(day, meal, "empty"));
    }
  }

  const ordered = days.flatMap((d) => PLAN_MEALS.map((m) => cells.get(slotKey(d, m))!));
  const thaw: ThawAdvice[] = [];
  for (const c of ordered) {
    if (c.kind !== "planned" || !c.frozen || !c.thawDay || !c.batchId) continue;
    const same = thaw.find((t) => t.day === c.thawDay && t.forDay === c.day && t.batchId === c.batchId);
    if (same) same.portions++;
    else thaw.push({ day: c.thawDay, forDay: c.day, batchId: c.batchId, name: c.name ?? "", portions: 1, late: c.late });
  }
  thaw.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

  const spare: SparePortion[] = [];
  const addSpare = (batch: BatchInfo, portions: number, frozen: boolean, until: string) => {
    if (portions <= 0) return;
    const same = spare.find((s) => s.batchId === batch.id && s.frozen === frozen);
    if (same) {
      same.portions += portions;
      if (until < same.until) same.until = until;
    } else spare.push({ batchId: batch.id, name: batch.name, portions, frozen, until });
  };
  for (const l of fridge) addSpare(l.batch, l.portions, false, l.eatBy);
  for (const l of freezer) addSpare(l.batch, l.portions, true, l.bestBefore);

  return { days, cells: ordered, spare, thaw };
}
