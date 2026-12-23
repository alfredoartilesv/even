import { localDay } from "../../core/tz";
import { uuidv7 } from "../../core/uuidv7";
import type { SqlDriver } from "../../db/driver";
import { deviceId } from "../../db/settings";
import { withTransaction } from "../../db/tx";
import { createLogger } from "../../core/log";
import { addMeasurement, deleteMeasurement, restoreMeasurement } from "../journal/entries";
import { parseSampleKey } from "./weight";

const log = createLogger("me.weighIns");

/** Changing and removing weigh-ins (reading them is in weight.ts, which the sync server also loads). */

export interface WeighInChange {
  kg: number;
  atMs: number;
  timeZone: string;
}

/** What undoing a change puts back. */
export type WeighInUndo = { kind: "manual"; removed: string; restored: string | null } | { kind: "synced"; correction: string; previous: string | null };

/**
 * Change a weigh-in, or remove it with null. A typed one is replaced by a new one (the old one
 * kept as deleted, for Undo); a synced one gets a correction that wins over the scale.
 */
export async function changeWeighIn(db: SqlDriver, key: string, change: WeighInChange | null, nowMs: number = Date.now()): Promise<WeighInUndo> {
  if (change && !(change.kg >= 20 && change.kg <= 400)) throw new Error("Weight must be between 20 and 400 kg");
  if (change && change.atMs > nowMs + 5 * 60_000) throw new Error("That time is in the future");
  if (key.startsWith("m:")) {
    const id = key.slice(2);
    return withTransaction(db, async () => {
      await deleteMeasurement(db, id, nowMs);
      const added = change
        ? await addMeasurement(db, { kind: "weight", value: change.kg, unit: "kg", atMs: change.atMs, timeZone: change.timeZone }, "user", nowMs)
        : null;
      log.info(change ? "weigh-in changed" : "weigh-in removed", { source: "manual" });
      return { kind: "manual", removed: id, restored: added };
    });
  }
  const s = parseSampleKey(key);
  return withTransaction(db, async () => {
    const [prev] = await db.all<{ id: string }>(
      "SELECT id FROM weight_corrections WHERE deleted_at IS NULL AND source = ? AND device = ? AND metric = ? AND external_id = ?",
      [s.source, s.device, s.metric, s.externalId],
    );
    if (prev) await db.run("UPDATE weight_corrections SET deleted_at = ?, updated_at = ? WHERE id = ?", [nowMs, nowMs, prev.id]);
    const id = uuidv7(nowMs);
    await db.run(
      `INSERT INTO weight_corrections (id, source, device, metric, external_id, value_kg, measured_at_ms, local_day, created_at, updated_at, origin_device_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        s.source,
        s.device,
        s.metric,
        s.externalId,
        change ? Math.round(change.kg * 100) / 100 : null,
        change?.atMs ?? null,
        change ? localDay(change.atMs, change.timeZone) : null,
        nowMs,
        nowMs,
        await deviceId(db, nowMs),
      ],
    );
    log.info(change ? "weigh-in changed" : "weigh-in removed", { source: "synced" });
    return { kind: "synced", correction: id, previous: prev?.id ?? null };
  });
}

export async function undoWeighInChange(db: SqlDriver, u: WeighInUndo, nowMs: number = Date.now()): Promise<void> {
  await withTransaction(db, async () => {
    if (u.kind === "manual") {
      if (u.restored) await deleteMeasurement(db, u.restored, nowMs);
      await restoreMeasurement(db, u.removed, nowMs);
      return;
    }
    await db.run("UPDATE weight_corrections SET deleted_at = ?, updated_at = ? WHERE id = ?", [nowMs, nowMs, u.correction]);
    if (u.previous) await db.run("UPDATE weight_corrections SET deleted_at = NULL, updated_at = ? WHERE id = ?", [nowMs, u.previous]);
  });
}
