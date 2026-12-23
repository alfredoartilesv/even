import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { autoBackupIfDue, backUpToAccount, listAccountBackups, restoreFromAccount } from "../src/domain/backup/accountBackups";
import { lastBackupSaved } from "../src/domain/backup/backup";
import { setBackupFrequency } from "../src/domain/backup/schedule";
import { logFood } from "../src/domain/food/food";
import { memorySecretStore, saveBackupPassword } from "../src/domain/settings/secrets";
import { sessionApi } from "../src/domain/cloudsync/session";
import { BACKUPS_KEPT } from "../server/backups";
import { firstPhone } from "../scripts/lib/syncScenario";
import { migratedDb } from "./helpers";
import { testServer } from "./serverHelpers";

let server: Awaited<ReturnType<typeof testServer>>;
before(async () => {
  server = await testServer();
});
after(() => server.pg.close());

const PASSWORD = "a long test password";
const DAY = 86_400_000;
async function phone() {
  const email = `${crypto.randomUUID()}@example.com`;
  return firstPhone(server, await server.stores.accounts.createInvite(email), email);
}

test("a backup kept in the account is the encrypted file: the server cannot read it, and it restores on another phone", async () => {
  const a = await phone();
  await logFood(a.db, { name: "Secret soup", meal: "lunch", calories: 300, proteinG: 10, carbsG: 30, fatG: 8, atMs: Date.now(), timeZone: "UTC" });
  const info = await backUpToAccount(a.db, a.session, PASSWORD, { fetchFn: server.fetchFn });
  assert.ok(await lastBackupSaved(a.db));

  const [stored] = await server.pg.query<{ blob: string }>("SELECT blob FROM backups WHERE id = $1", [info.id]);
  assert.equal(stored.blob.includes("Secret soup"), false, "the server holds ciphertext only");

  const { db: fresh } = await migratedDb();
  await assert.rejects(restoreFromAccount(fresh, a.session, info.id, "the wrong password", server.fetchFn));
  const report = await restoreFromAccount(fresh, a.session, info.id, PASSWORD, server.fetchFn);
  assert.ok(report.rows.food_entries >= 1);
  const [row] = await fresh.all<{ name: string }>("SELECT name FROM food_entries");
  assert.equal(row.name, "Secret soup");
});

test("the account keeps the newest copies only, and another account cannot read them", async () => {
  const a = await phone();
  for (let i = 0; i < BACKUPS_KEPT + 2; i++) await backUpToAccount(a.db, a.session, PASSWORD, { fetchFn: server.fetchFn, nowMs: Date.now() + i });
  const list = await listAccountBackups(a.session, server.fetchFn);
  assert.equal(list.length, BACKUPS_KEPT);

  const b = await phone();
  await assert.rejects(sessionApi(b.session, server.fetchFn).getBackup(list[0].id), /No such backup/);
  assert.deepEqual(await listAccountBackups(b.session, server.fetchFn), []);
});

test("the automatic backup runs when due with a saved password, and not otherwise", async () => {
  const a = await phone();
  const secrets = memorySecretStore();
  const now = Date.now();
  assert.equal(await autoBackupIfDue(a.db, secrets, a.session, { fetchFn: server.fetchFn, nowMs: now }), null, "no password saved yet");
  await saveBackupPassword(secrets, PASSWORD);
  assert.equal(await autoBackupIfDue(a.db, secrets, null, { fetchFn: server.fetchFn, nowMs: now }), null, "no account");
  assert.ok(await autoBackupIfDue(a.db, secrets, a.session, { fetchFn: server.fetchFn, nowMs: now }));
  await setBackupFrequency(a.db, "weekly", now);
  assert.equal(await autoBackupIfDue(a.db, secrets, a.session, { fetchFn: server.fetchFn, nowMs: now + 3 * DAY }), null, "not due yet");
  assert.ok(await autoBackupIfDue(a.db, secrets, a.session, { fetchFn: server.fetchFn, nowMs: now + 7 * DAY }));
  await setBackupFrequency(a.db, "never", now);
  assert.equal(await autoBackupIfDue(a.db, secrets, a.session, { fetchFn: server.fetchFn, nowMs: now + 60 * DAY }), null);
});
