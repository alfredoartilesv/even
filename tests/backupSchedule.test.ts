import test from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "./helpers";
import { backupIsDue, getBackupFrequency, setBackupFrequency } from "../src/domain/backup/schedule";
import { loadBackupPassword, memorySecretStore } from "../src/domain/settings/secrets";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 20, 10);

test("backup frequency: Monthly until the owner picks, then what they picked", async () => {
  const { db } = await migratedDb();
  assert.equal(await getBackupFrequency(db), "monthly");
  await setBackupFrequency(db, "weekly", NOW);
  assert.equal(await getBackupFrequency(db), "weekly");
});

test("a backup is due with none yet, after its time has passed, and never with Never", () => {
  assert.equal(backupIsDue("daily", null, NOW), true);
  assert.equal(backupIsDue("daily", NOW - 12 * 60 * 60_000, NOW), false);
  assert.equal(backupIsDue("daily", NOW - DAY, NOW), true);
  assert.equal(backupIsDue("weekly", NOW - 6 * DAY, NOW), false);
  assert.equal(backupIsDue("weekly", NOW - 7 * DAY, NOW), true);
  assert.equal(backupIsDue("monthly", NOW - 31 * DAY, NOW), true);
  assert.equal(backupIsDue("never", null, NOW), false);
});

test("a backup password an older version saved is still read, to open its backups", async () => {
  const store = memorySecretStore();
  assert.equal(await loadBackupPassword(store), null);
  await store.set("backup.password", "a long test password");
  assert.equal(await loadBackupPassword(store), "a long test password");
});
