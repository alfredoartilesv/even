import type { BackupInfo } from "../../core/syncWire";
import { createLogger } from "../../core/log";
import type { SqlDriver } from "../../db/driver";
import { sessionApi, type SyncSession } from "../cloudsync/session";
import { loadBackupPassword, type SecretStore } from "../settings/secrets";
import { exportBackup, lastBackupSaved, markBackupSaved, restoreBackup, type RestoreReport } from "./backup";
import { backupIsDue, getBackupFrequency } from "./schedule";

const log = createLogger("backup.account");

/**
 * Backups kept in the Even account (2.0). The file is the same encrypted backup the owner can save
 * by hand, made with the backup password kept in the phone's secure storage, so the server holds
 * bytes it cannot open. The server keeps the newest five (server/backups.ts).
 */

export async function backUpToAccount(
  db: SqlDriver,
  session: SyncSession,
  password: string,
  opts: { fetchFn?: typeof fetch; nowMs?: number } = {},
): Promise<BackupInfo> {
  const { text } = await exportBackup(db, password, { syncAccountId: session.accountId, now: opts.nowMs });
  const info = await sessionApi(session, opts.fetchFn).putBackup(text);
  await markBackupSaved(db, opts.nowMs);
  log.info("backup kept in the account", { bytes: info.bytes });
  return info;
}

export const listAccountBackups = (session: SyncSession, fetchFn?: typeof fetch) => sessionApi(session, fetchFn).backups();

export async function restoreFromAccount(db: SqlDriver, session: SyncSession, id: string, password: string, fetchFn?: typeof fetch): Promise<RestoreReport> {
  const { blob } = await sessionApi(session, fetchFn).getBackup(id);
  return restoreBackup(db, blob, password, { syncAccountId: session.accountId });
}

/**
 * The automatic backup: when one is due at the owner's frequency, a password is saved and the
 * device is connected to an account. Called after a sync. Never throws: a failure is logged and
 * tried again at the next sync, and Settings still says a backup is due.
 */
export async function autoBackupIfDue(
  db: SqlDriver,
  secrets: SecretStore,
  session: SyncSession | null,
  opts: { fetchFn?: typeof fetch; nowMs?: number } = {},
): Promise<BackupInfo | null> {
  if (!session) return null;
  const nowMs = opts.nowMs ?? Date.now();
  try {
    if (!backupIsDue(await getBackupFrequency(db), await lastBackupSaved(db), nowMs)) return null;
    const password = await loadBackupPassword(secrets);
    if (!password) return null;
    return await backUpToAccount(db, session, password, { ...opts, nowMs });
  } catch (err) {
    log.warn("automatic backup failed", { err });
    return null;
  }
}
