import test from "node:test";
import assert from "node:assert/strict";
import { listAgentActions, undoAgentAction, type ActionContext } from "../src/domain/claude/actions";
import { calorieReadingsTool } from "../src/domain/claude/energyActions";
import { daySnapshots, recordSnapshot } from "../src/domain/energy/snapshots";
import { applyTool, migratedDb, proposeTool } from "./helpers";

// Garmin's calorie readings through the connector (src/domain/claude/energyActions.ts): a stale one,
// taken before the watch reached Garmin, draws a vertical step in Today's burned line; the owner removes it.
const NOW = Date.UTC(2027, 0, 1, 18, 0, 0); // 1 Jan 2027, 19:00 in Madrid
const TZ = "Europe/Madrid";

async function setup() {
  const { db } = await migratedDb();
  const ctx: ActionContext = { db, deviceId: "device-1", now: NOW, timeZone: TZ };
  const add = (id: string, atMs: number, total: number) =>
    db.run(
      "INSERT INTO energy_snapshots (id, source, local_day, synced_at_ms, total_kcal, active_kcal, bmr_kcal, steps, created_at, origin_device_id) VALUES (?, 'garmin', '2027-01-01', ?, ?, 100, 900, 5000, ?, 'device-1')",
      [id, atMs, total, atMs],
    );
  await add("r1", Date.UTC(2027, 0, 1, 9, 0), 1100);
  await add("r2", Date.UTC(2027, 0, 1, 13, 0), 1150); // stale: the watch had not reached Garmin
  await add("r3", Date.UTC(2027, 0, 1, 13, 5), 1900);
  return { db, ctx };
}

test("calorie_readings lists the day's readings oldest first with their ids and UTC times", async () => {
  const { db } = await setup();
  const out = (await calorieReadingsTool.run(db, { day: "2027-01-01" })) as { result: { readings: { id: string; synced_at_utc: string }[] }; summary: string };
  assert.deepEqual(
    out.result.readings.map((r) => [r.id, r.synced_at_utc]),
    [
      ["r1", "2027-01-01T09:00"],
      ["r2", "2027-01-01T13:00"],
      ["r3", "2027-01-01T13:05"],
    ],
  );
  assert.equal(out.summary, "Calorie readings, 2027-01-01 (3)");
  await assert.rejects(calorieReadingsTool.run(db, { day: "1 Jan" }));
});

test("delete_calorie_readings removes a stale reading from the burned line, and undo brings it back", async () => {
  const { db, ctx } = await setup();
  const { id, proposal } = await applyTool(ctx, "delete_calorie_readings", { reading_ids: ["r2"] });
  assert.equal(proposal.summary, "Remove 1 calorie reading");
  assert.deepEqual(proposal.lines, ["2027-01-01 14:00: 1150 kcal burned so far"]);
  assert.deepEqual(
    (await daySnapshots(db, "2027-01-01")).map((s) => s.totalKcal),
    [1100, 1900],
  );
  const listed = (await calorieReadingsTool.run(db, { day: "2027-01-01" })) as { result: { readings: unknown[] } };
  assert.equal(listed.result.readings.length, 2, "a removed reading is not listed again");
  const [action] = await listAgentActions(db);
  assert.equal(action.status, "applied");

  await undoAgentAction(db, id, NOW + 1000);
  assert.deepEqual(
    (await daySnapshots(db, "2027-01-01")).map((s) => s.totalKcal),
    [1100, 1150, 1900],
  );
});

test("an unknown or already removed reading is refused, and so are more than 50 ids", async () => {
  const { ctx } = await setup();
  await assert.rejects(proposeTool(ctx, "delete_calorie_readings", { reading_ids: ["nope"] }), /No calorie reading with id nope/);
  await applyTool(ctx, "delete_calorie_readings", { reading_ids: ["r1", "r1"] });
  await assert.rejects(proposeTool(ctx, "delete_calorie_readings", { reading_ids: ["r1"] }), /No calorie reading/);
  await assert.rejects(proposeTool(ctx, "delete_calorie_readings", { reading_ids: Array.from({ length: 51 }, (_, i) => `x${i}`) }));
});

test("the next sync compares with the last reading kept, not a removed one", async () => {
  const { db, ctx } = await setup();
  await applyTool(ctx, "delete_calorie_readings", { reading_ids: ["r3"] });
  // No synced day values in this database: nothing to keep, whatever was removed.
  assert.equal(await recordSnapshot(db, "garmin", "2027-01-01", NOW), false);
  assert.equal((await daySnapshots(db, "2027-01-01")).length, 2);
});
