import type { SqlDriver } from "../../db/driver";
import { addDays } from "../../core/tz";
import { listMealPreps, loadStock } from "./mealPrep";

/**
 * Meal prep for Today's bell (story S15, "See that a portion is about to go off"): fridge portions
 * whose last good day is today or tomorrow, so they get eaten or frozen before they are thrown away.
 * key names the batch, the day and whether it is today, so a notice seen once does not light the dot
 * again until the day it goes off.
 */
export interface PrepNotice {
  key: string;
  name: string;
  portions: number;
  eatBy: string;
  today: boolean;
}

export async function prepNotices(db: SqlDriver, today: string): Promise<PrepNotice[]> {
  const [stock, preps] = await Promise.all([loadStock(db), listMealPreps(db)]);
  const soon = addDays(today, 1);
  const out: PrepNotice[] = [];
  for (const s of stock) {
    const byDay = new Map<string, number>();
    for (const lot of s.fridge)
      if (lot.portions > 0 && lot.eatBy >= today && lot.eatBy <= soon) byDay.set(lot.eatBy, (byDay.get(lot.eatBy) ?? 0) + lot.portions);
    for (const [eatBy, portions] of byDay) {
      const name = preps.find((p) => p.id === s.batch.mealPrepId)?.name ?? "A portion";
      out.push({ key: `off:${s.batch.id}:${eatBy}:${eatBy === today ? "today" : "soon"}`, name, portions, eatBy, today: eatBy === today });
    }
  }
  return out.sort((a, b) => a.eatBy.localeCompare(b.eatBy) || a.name.localeCompare(b.name));
}
