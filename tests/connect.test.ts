import test from "node:test";
import assert from "node:assert/strict";
import { claudeConnection, disconnectClaude } from "../src/domain/claude/connect";
import { loadClaudeKey, memorySecretStore, SECRET_KEYS } from "../src/domain/settings/secrets";
import { migratedDb } from "./helpers";

const KEY = "sk-ant-api03-test-key-not-real-000000AbCd";
const NOW = 1_800_000_000_000;

// Since 2.0 the app no longer connects a key: Connections only shows a key the old Coach chat saved, and forgets it.
test("a key from the old Coach chat shows with its last 4 characters, and Forget key removes it and its facts", async () => {
  const { db } = await migratedDb();
  const secrets = memorySecretStore();
  assert.deepEqual(await claudeConnection(db, secrets), { status: "not_connected", keyHint: null, verifiedAtMs: null, problem: null });

  await secrets.set(SECRET_KEYS.claudeKey, KEY);
  assert.deepEqual(await claudeConnection(db, secrets), { status: "connected", keyHint: "…AbCd", verifiedAtMs: null, problem: null });

  await disconnectClaude(db, secrets, NOW);
  assert.equal(await loadClaudeKey(secrets), null);
  assert.deepEqual(await claudeConnection(db, secrets), { status: "not_connected", keyHint: null, verifiedAtMs: null, problem: null });
});
