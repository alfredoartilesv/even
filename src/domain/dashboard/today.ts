import type { SqlDriver } from "../../db/driver";
import { localDay, tzOffsetMinutes } from "../../core/tz";
import { loadStock } from "../mealprep/mealPrep";
import type { PlanMeal } from "../mealprep/plan";
import { loadFivePlan } from "../mealprep/planStore";

/**
 * What Today suggests eating next (2.0, "Tonight"): the next meal of today's five-day plan
 * (mealprep/plan.ts) that has a portion from the fridge on it, with its recipe's calories and
 * protein per portion. Nothing once today's meals are eaten or left free, or when the portion
 * is still in the freezer. From 15:00 only dinner counts.
 */
export interface NextUp {
  batchId: string;
  name: string;
  meal: PlanMeal;
  /** Portions of that batch ready in the fridge. */
  fridge: number;
  eatBy: string;
  kcal: number | null;
  proteinG: number | null;
}

export async function nextUp(db: SqlDriver, timeZone: string, nowMs: number = Date.now()): Promise<NextUp | null> {
  const day = localDay(nowMs, timeZone);
  const hour = new Date(nowMs + tzOffsetMinutes(nowMs, timeZone) * 60_000).getUTCHours();
  const plan = await loadFivePlan(db, { today: day, nowMs, timeZone, days: 1 });
  const cell = plan.cells.find((c) => c.kind === "planned" && !c.frozen && c.batchId && c.eatBy && (hour < 15 || c.meal === "dinner"));
  if (!cell?.batchId || !cell.eatBy) return null;
  const [stock] = await loadStock(db, { batchId: cell.batchId });
  const [p] = await db.all<{ calories: number | null; protein_g: number | null }>("SELECT calories, protein_g FROM meal_preps WHERE id = ?", [
    stock?.batch.mealPrepId ?? "",
  ]);
  return {
    batchId: cell.batchId,
    name: cell.name ?? "",
    meal: cell.meal,
    fridge: stock ? stock.fridge.filter((l) => l.readyAtMs <= nowMs).reduce((n, l) => n + l.portions, 0) : 0,
    eatBy: cell.eatBy,
    kcal: p?.calories ?? null,
    proteinG: p?.protein_g ?? null,
  };
}

/**
 * Which of Today's optional cards show (the owner, 23 Dec 2026): How are you only until the day's
 * mood and energy are both saved, Shopping only while a list has something left to buy, the portion
 * only when today has a meal planned from meal prep. A card with nothing to say takes no room.
 */
export function todayCards(a: {
  isToday: boolean;
  note: { mood: number | null; energy: number | null } | null;
  list: { open: number } | null;
  next: unknown;
}): { feel: boolean; shopping: boolean; next: boolean } {
  return {
    feel: a.isToday && (a.note?.mood == null || a.note?.energy == null),
    shopping: !!a.list && a.list.open > 0,
    next: a.isToday && a.next != null,
  };
}

export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack";

/** The meal the next hours are about, from the local hour: what Next up is called. */
export function slotAt(hour: number): MealSlot {
  return hour < 10 ? "breakfast" : hour < 15 ? "lunch" : hour < 21 ? "dinner" : "snack";
}
