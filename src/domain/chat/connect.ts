import { createLogger } from "../../core/log";
import type { SqlDriver } from "../../db/driver";
import { getSetting, setSetting } from "../../db/settings";
import { clearClaudeKey, loadClaudeKey, type SecretStore } from "../settings/secrets";

/**
 * Connecting the app to Claude.
 *
 * Why an API key and not a "Sign in with Claude" login: the Claude API authenticates with API
 * keys, Workload Identity Federation (servers) or App Attest (registered iOS/macOS apps only).
 * There is no OAuth sign-in for third-party Android apps, and a Claude.ai subscription does not
 * cover API use; usage is billed to a Claude Console workspace (docs/architecture.md section 5).
 * So connecting = create a key in the Console, paste it, and the app verifies it before saving.
 *
 * State: the key itself in the Keystore (SecretStore), never in SQLite. In app_settings only
 * non-secret facts: when it was verified, its last 4 characters (to recognise it), and a problem
 * message when a request was rejected later (revoked or expired key).
 */

const log = createLogger("chat.connect");

const KEYS = { verifiedAt: "claude.verified_at", keyHint: "claude.key_hint", problem: "claude.problem" } as const;

export type ConnectionStatus = "not_connected" | "connected" | "needs_attention";

export interface ClaudeConnection {
  status: ConnectionStatus;
  /** "…AbCd": the last 4 characters, to recognise which key is in use. */
  keyHint: string | null;
  verifiedAtMs: number | null;
  /** Why the last request was rejected (needs_attention only). */
  problem: string | null;
}

export async function claudeConnection(db: SqlDriver, secrets: SecretStore): Promise<ClaudeConnection> {
  const key = await loadClaudeKey(secrets);
  if (!key) return { status: "not_connected", keyHint: null, verifiedAtMs: null, problem: null };
  const verified = Number(await getSetting(db, KEYS.verifiedAt));
  const problem = (await getSetting(db, KEYS.problem)) || null;
  return {
    status: problem ? "needs_attention" : "connected",
    keyHint: (await getSetting(db, KEYS.keyHint)) || `…${key.slice(-4)}`,
    verifiedAtMs: Number.isFinite(verified) && verified > 0 ? verified : null,
    problem,
  };
}

/** Remove the key from the phone. Conversations stay; the chat asks to connect again. */
export async function disconnectClaude(db: SqlDriver, secrets: SecretStore, now: number = Date.now()): Promise<void> {
  await clearClaudeKey(secrets);
  for (const k of Object.values(KEYS)) await setSetting(db, k, "", now);
  log.info("Claude disconnected");
}
