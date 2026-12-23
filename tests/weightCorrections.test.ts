import test from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./helpers";
import { listWeighIns, latestWeighIn } from "../src/domain/me/weight";
import { changeWeighIn, undoWeighInChange } from "../src/domain/me/weighIns";
import { dailySeries, metricsDays } from "../src/domain/metrics/queries";

// Invented numbers only: the repo is public.
const NOW = Date.UTC(2026, 10, 3, 9, 0);

async function withSynced() {
  const { db } = await migratedDb();
  await db.run(
    `INSERT INTO health_samples (id, source, device, external_id, metric, start_ms, offset_min, value_num, unit, local_day, created_at, updated_at)
     VALUES ('s1', 'garmin', 'Scale', 'w-1', 'body_weightInGrams', ?, 60, 81000, 'grams', '2026-11-03', ?, ?)`,
    [NOW, NOW, NOW],
  );
  return db;
}

test("a synced weigh-in the owner corrects reads corrected everywhere, also after the scale's row is written again", async () => {
  const db = await withSynced();
  const [w] = await listWeighIns(db, "2026-11-01", "2026-11-05");
  assert.equal(w.kg, 81);
  const undo = await changeWeighIn(db, w.key, { kg: 79.5, atMs: NOW, timeZone: "Europe/Madrid" }, NOW + 1000);
  assert.equal((await latestWeighIn(db, "2026-11-05"))?.kg, 79.5);
  // The next sync writes the same sample again: the correction still wins.
  await db.run("UPDATE health_samples SET value_num = 81000, updated_at = ? WHERE id = 's1'", [NOW + 5000]);
  assert.equal((await listWeighIns(db, "2026-11-01", "2026-11-05"))[0].kg, 79.5);
  const days = await metricsDays(db, ["body_weightInGrams"], "2026-11-01", "2026-11-05");
  const v = days.get("body_weightInGrams")!.values.get("2026-11-03");
  assert.ok(v === undefined || v === 79500, "the daily value is the corrected one when there is one");
  const series = await dailySeries(db, "body_weightInGrams", "2026-11-01", "2026-11-05");
  for (const s of series) for (const p of s.points) if (p.day === "2026-11-03") assert.equal(p.value, 79500);
  await undoWeighInChange(db, undo, NOW + 6000);
  assert.equal((await latestWeighIn(db, "2026-11-05"))?.kg, 81);
});

test("removing a synced weigh-in hides it, and Undo brings it back", async () => {
  const db = await withSynced();
  const [w] = await listWeighIns(db, "2026-11-01", "2026-11-05");
  const undo = await changeWeighIn(db, w.key, null, NOW + 1000);
  assert.deepEqual(await listWeighIns(db, "2026-11-01", "2026-11-05"), []);
  await undoWeighInChange(db, undo, NOW + 2000);
  assert.equal((await listWeighIns(db, "2026-11-01", "2026-11-05")).length, 1);
});
