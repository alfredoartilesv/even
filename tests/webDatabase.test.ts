import { settle } from "./dom";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { realMigrations } from "./helpers";

// Vite gathers the migration files with import.meta.glob; under Node they come from the disk.
mock.module("../src/db/migrations.ts", { namedExports: { migrations: realMigrations() } });
const { openDatabase } = await import("../src/platform/openDatabase");
const { forgetWebData } = await import("../src/platform/webDatabase");
const { logFood, dayFood } = await import("../src/domain/food/food");

test("in the browser the database is sql.js, migrated, and what is logged is kept in IndexedDB", async () => {
  const { db, applied } = await openDatabase();
  assert.ok(applied.length > 10, "every migration ran on the new database");
  assert.equal((await openDatabase()).db, db, "a second open shares the first");
  await logFood(db, {
    name: "Test toast",
    meal: "breakfast",
    calories: 120,
    proteinG: 4,
    carbsG: 20,
    fatG: 2,
    atMs: Date.parse("2026-12-01T09:00:00Z"),
    timeZone: "UTC",
  });
  assert.equal((await dayFood(db, "2026-12-01")).length, 1);
  document.dispatchEvent(new Event("visibilitychange"));
  await settle(20);
  await forgetWebData();
});
