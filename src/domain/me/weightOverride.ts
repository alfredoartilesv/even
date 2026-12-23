import type { SqlDriver } from "../../db/driver.js";

const WEIGHT = new Set(["body_weightInGrams", "weight", "body_weight"]);

/**
 * The owner's corrections of synced weigh-ins (weight_corrections, schema 0019) as day values in
 * the metric's own unit, for the daily numbers that the goals, Today and the Claude connector read.
 * null: the owner removed that day's weigh-in. The latest correction of a day wins. Other metrics
 * get an empty map without a query.
 */
export async function weightDayOverrides(db: SqlDriver, metric: string, from: string, to: string): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  if (!WEIGHT.has(metric)) return out;
  const rows = await db.all<{ local_day: string; value_kg: number | null }>(
    "SELECT local_day, value_kg FROM weight_corrections WHERE deleted_at IS NULL AND metric = ? AND local_day BETWEEN ? AND ? ORDER BY measured_at_ms",
    [metric, from, to],
  );
  const factor = metric.endsWith("InGrams") ? 1000 : 1;
  for (const r of rows) out.set(r.local_day, r.value_kg === null ? null : r.value_kg * factor);
  return out;
}

/** Apply the overrides to a day → value map, in place. */
export function applyOverrides(values: Map<string, number>, over: Map<string, number | null>): void {
  for (const [day, v] of over) {
    if (v === null) values.delete(day);
    else values.set(day, v);
  }
}
