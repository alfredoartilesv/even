import { addDays } from "../../core/tz.js";
import { createLogger } from "../../core/log.js";
import type { SqlDriver } from "../../db/driver.js";
import { deviceId } from "../../db/settings.js";
import { loadStock } from "./mealPrep.js";
import { PLAN_DAYS, planFiveDays, slotId, type FivePlan, type PlanMeal, type SlotChange } from "./plan.js";

const log = createLogger("mealprep.plan");

/** The five-day plan as it stands: stock, the owner's changes (meal_plan_slots, schema 0020) and what was eaten. */
export async function loadFivePlan(db: SqlDriver, opts: { today: string; nowMs: number; timeZone: string; days?: number }): Promise<FivePlan> {
  const to = addDays(opts.today, (opts.days ?? PLAN_DAYS) - 1);
  const [stock, rows, eaten] = await Promise.all([
    loadStock(db),
    db.all<{ local_day: string; meal: PlanMeal; state: "pinned" | "free"; batch_id: string | null }>(
      "SELECT local_day, meal, state, batch_id FROM meal_plan_slots WHERE deleted_at IS NULL AND local_day BETWEEN ? AND ?",
      [opts.today, to],
    ),
    db.all<{ local_day: string; n: number }>(
      `SELECT m.local_day, SUM(m.portions) AS n FROM meal_prep_moves m
       JOIN meal_prep_batches b ON b.id = m.batch_id AND b.deleted_at IS NULL
       WHERE m.deleted_at IS NULL AND m.kind = 'eat' AND m.local_day BETWEEN ? AND ? GROUP BY m.local_day`,
      [opts.today, to],
    ),
  ]);
  return planFiveDays(
    stock,
    rows.map((r) => ({ day: r.local_day, meal: r.meal, state: r.state, batchId: r.batch_id })),
    { ...opts, eaten: new Map(eaten.map((e) => [e.local_day, e.n])) },
  );
}

/**
 * Set or clear the owner's change to one meal; returns what was there before, so the caller can
 * offer Undo with the same function. null clears it: the planner fills the meal again.
 */
export async function setSlot(
  db: SqlDriver,
  day: string,
  meal: PlanMeal,
  change: Pick<SlotChange, "state" | "batchId"> | null,
  nowMs: number = Date.now(),
): Promise<Pick<SlotChange, "state" | "batchId"> | null> {
  const id = slotId(day, meal);
  const [prev] = await db.all<{ state: "pinned" | "free"; batch_id: string | null; deleted_at: number | null }>(
    "SELECT state, batch_id, deleted_at FROM meal_plan_slots WHERE id = ?",
    [id],
  );
  const before = prev && prev.deleted_at === null ? { state: prev.state, batchId: prev.batch_id } : null;
  if (change === null) {
    if (prev) await db.run("UPDATE meal_plan_slots SET deleted_at = ?, updated_at = ? WHERE id = ?", [nowMs, nowMs, id]);
  } else {
    if (change.state === "pinned" && !change.batchId) throw new Error("Pick a portion for this meal");
    const batchId = change.state === "pinned" ? change.batchId : null;
    if (prev) {
      await db.run("UPDATE meal_plan_slots SET state = ?, batch_id = ?, deleted_at = NULL, updated_at = ? WHERE id = ?", [change.state, batchId, nowMs, id]);
    } else {
      await db.run(
        `INSERT INTO meal_plan_slots (id, local_day, meal, state, batch_id, created_at, updated_at, origin_device_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, day, meal, change.state, batchId, nowMs, nowMs, await deviceId(db, nowMs)],
      );
    }
  }
  log.info("plan meal changed", { meal, state: change?.state ?? "auto" });
  return before;
}

/**
 * Drag a planned meal onto another one (2.0, PrepMove): the two swap; onto a free or empty meal,
 * the portion goes there and the meal it left stays free. Returns an undo.
 */
export async function moveMeal(
  db: SqlDriver,
  plan: FivePlan,
  from: { day: string; meal: PlanMeal },
  to: { day: string; meal: PlanMeal },
  nowMs: number = Date.now(),
): Promise<() => Promise<void>> {
  const cell = (p: { day: string; meal: PlanMeal }) => plan.cells.find((c) => c.day === p.day && c.meal === p.meal);
  const a = cell(from);
  const b = cell(to);
  if (!a || !b || a.kind !== "planned" || !a.batchId || (from.day === to.day && from.meal === to.meal)) return async () => {};
  const prevTo = await setSlot(db, to.day, to.meal, { state: "pinned", batchId: a.batchId }, nowMs);
  const prevFrom = await setSlot(
    db,
    from.day,
    from.meal,
    b.kind === "planned" && b.batchId ? { state: "pinned", batchId: b.batchId } : { state: "free", batchId: null },
    nowMs,
  );
  return async () => {
    await setSlot(db, to.day, to.meal, prevTo);
    await setSlot(db, from.day, from.meal, prevFrom);
  };
}
