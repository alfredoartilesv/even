import type { BackupInfo } from "../../core/syncWire";
import { createLogger } from "../../core/log";
import type { SqlDriver } from "../../db/driver";
import { fromHex, toHex } from "../cloudsync/keys";
import { sessionApi, type SyncSession } from "../cloudsync/session";
import { BackupError, exportBackup, lastBackupSaved, markBackupSaved, restoreBackup, type RestoreReport } from "./backup";
import { backupIsDue, getBackupFrequency } from "./schedule";

const log = createLogger("backup.account");

/**
 * Backups kept in the Even account, the only place a backup goes (the owner's ask, 29 Dec 2026: no
 * file, no password). Each is the usual encrypted backup, sealed with a secret derived from the
 * account data key, which only the account's devices hold: the server keeps bytes it cannot open,
 * and any device of the account can restore without typing anything. The server keeps the newest
 * five (server/backups.ts).
 */

/** The backup's secret: an HMAC of a fixed label under the account data key (never stored, never sent). */
export async function accountBackupSecret(session: SyncSession): Promise<string> {
  const key = await crypto.subtle.importKey("raw", fromHex(session.adk), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("even account backup v1"))));
}

export async function backUpToAccount(db: SqlDriver, session: SyncSession, opts: { fetchFn?: typeof fetch; nowMs?: number } = {}): Promise<BackupInfo> {
  const { text } = await exportBackup(db, await accountBackupSecret(session), { syncAccountId: session.accountId, now: opts.nowMs });
  const info = await sessionApi(session, opts.fetchFn).putBackup(text);
  await markBackupSaved(db, opts.nowMs);
  log.info("backup kept in the account", { bytes: info.bytes });
  return info;
}

export const listAccountBackups = (session: SyncSession, fetchFn?: typeof fetch) => sessionApi(session, fetchFn).backups();

/** Thrown when a backup made before 29 Dec 2026 opens with none of the secrets tried: its old backup password is needed. */
export class OldBackupPasswordNeeded extends BackupError {}

/**
 * Restores one of the account's backups: with the account's secret, or, for one made before backups
 * stopped asking for a password, with the old backup passwords given (the one saved on this phone, or typed).
 */
export async function restoreFromAccount(
  db: SqlDriver,
  session: SyncSession,
  id: string,
  opts: { oldPasswords?: (string | null)[]; fetchFn?: typeof fetch } = {},
): Promise<RestoreReport> {
  const { blob } = await sessionApi(session, opts.fetchFn).getBackup(id);
  const secrets = [await accountBackupSecret(session), ...(opts.oldPasswords ?? []).filter((p): p is string => !!p)];
  for (const secret of secrets) {
    try {
      return await restoreBackup(db, blob, secret, { syncAccountId: session.accountId });
    } catch (err) {
      // Only a wrong secret tries the next one; anything else (a newer schema, a failed write) stops here.
      if (!(err instanceof BackupError) || !/Wrong password/.test(err.message)) throw err;
    }
  }
  throw new OldBackupPasswordNeeded("This backup was made with a backup password. Type it to restore it.");
}

/**
 * The automatic backup: when one is due at the owner's frequency and the device is connected to an
 * account. Called after a sync. Never throws: a failure is logged and tried again at the next sync,
 * and Settings still says a backup is due.
 */
export async function autoBackupIfDue(
  db: SqlDriver,
  session: SyncSession | null,
  opts: { fetchFn?: typeof fetch; nowMs?: number } = {},
): Promise<BackupInfo | null> {
  if (!session) return null;
  const nowMs = opts.nowMs ?? Date.now();
  try {
    if (!backupIsDue(await getBackupFrequency(db), await lastBackupSaved(db), nowMs)) return null;
    return await backUpToAccount(db, session, { ...opts, nowMs });
  } catch (err) {
    log.warn("automatic backup failed", { err });
    return null;
  }
}
