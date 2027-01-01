import { uuidv7 } from "../../core/uuidv7.js";
import type { SqlDriver } from "../../db/driver.js";
import { deviceId } from "../../db/settings.js";
import { createLogger } from "../../core/log.js";
import { metricsDays } from "../metrics/queries.js";

const log = createLogger("energy.snapshots");

/**
 * What Garmin said had been burned so far, at each sync (energy_snapshots, schema 0019). A
 * day's totals change between syncs, so each one is kept: together they draw the burned line
 * through the day on Today. A sync that brought nothing new adds no row.
 */

export interface EnergySnapshot {
  atMs: number;
  totalKcal: number | null;
  activeKcal: number | null;
  bmrKcal: number | null;
  steps: number | null;
}

const METRICS = { total: "daily_totalKilocalories", active: "daily_activeKilocalories", bmr: "daily_bmrKilocalories", steps: "daily_steps" } as const;

/** Keep the day's totals as they stand after a sync. Returns whether a row was added. */
export async function recordSnapshot(db: SqlDriver, source: string, day: string, nowMs: number = Date.now()): Promise<boolean> {
  const m = await metricsDays(db, Object.values(METRICS), day, day);
  const v = (name: string) => m.get(name)?.values.get(day) ?? null;
  const snap = { total: v(METRICS.total), active: v(METRICS.active), bmr: v(METRICS.bmr), steps: v(METRICS.steps) };
  if (snap.total === null && snap.steps === null) return false;
  const [last] = await db.all<{ total_kcal: number | null; steps: number | null; active_kcal: number | null }>(
    "SELECT total_kcal, active_kcal, steps FROM energy_snapshots WHERE local_day = ? AND source = ? AND deleted_at IS NULL ORDER BY synced_at_ms DESC LIMIT 1",
    [day, source],
  );
  if (last && last.total_kcal === snap.total && last.steps === snap.steps && last.active_kcal === snap.active) return false;
  await db.run(
    `INSERT INTO energy_snapshots (id, source, local_day, synced_at_ms, total_kcal, active_kcal, bmr_kcal, steps, created_at, updated_at, origin_device_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [uuidv7(nowMs), source, day, nowMs, snap.total, snap.active, snap.bmr, snap.steps, nowMs, nowMs, await deviceId(db, nowMs)],
  );
  log.debug("energy snapshot kept");
  return true;
}

/** The day's snapshots, oldest first. */
export async function daySnapshots(db: SqlDriver, day: string): Promise<EnergySnapshot[]> {
  const rows = await db.all<{ synced_at_ms: number; total_kcal: number | null; active_kcal: number | null; bmr_kcal: number | null; steps: number | null }>(
    "SELECT synced_at_ms, total_kcal, active_kcal, bmr_kcal, steps FROM energy_snapshots WHERE local_day = ? AND deleted_at IS NULL ORDER BY synced_at_ms",
    [day],
  );
  return rows.map((r) => ({ atMs: r.synced_at_ms, totalKcal: r.total_kcal, activeKcal: r.active_kcal, bmrKcal: r.bmr_kcal, steps: r.steps }));
}
