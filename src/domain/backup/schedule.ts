import type { SqlDriver } from "../../db/driver";
import { getSetting, setSetting } from "../../db/settings";

/**
 * How often the owner wants a backup (2.0, Settings > Privacy and data > Backup): Never, Daily,
 * Weekly or Monthly. Kept in settings, so it syncs like the other choices. When one is due, the
 * menu and Today's bell say so, and Back up now uses the password saved once in the Keystore.
 */
export type BackupFrequency = "never" | "daily" | "weekly" | "monthly";

export const BACKUP_FREQUENCIES: BackupFrequency[] = ["never", "daily", "weekly", "monthly"];
const KEY = "backup_frequency";
const DAY = 86_400_000;
const EVERY: Record<Exclude<BackupFrequency, "never">, number> = { daily: DAY, weekly: 7 * DAY, monthly: 30 * DAY };

export async function getBackupFrequency(db: SqlDriver): Promise<BackupFrequency> {
  const v = await getSetting(db, KEY);
  // Before 2.0 there was no choice: a month-old backup got a nudge, as Monthly does.
  return v && (BACKUP_FREQUENCIES as string[]).includes(v) ? (v as BackupFrequency) : "monthly";
}

export async function setBackupFrequency(db: SqlDriver, f: BackupFrequency, nowMs: number = Date.now()): Promise<void> {
  await setSetting(db, KEY, f, nowMs);
}

/** Whether a backup is due: never with Never, always when there has been none, else once the time has passed. */
export function backupIsDue(f: BackupFrequency, lastMs: number | null, nowMs: number = Date.now()): boolean {
  if (f === "never") return false;
  return lastMs === null || nowMs - lastMs >= EVERY[f] - 60 * 60_000;
}

/** When the next backup is due: now when there has been none, else the last one plus the frequency; null with Never. */
export function nextBackupDue(f: BackupFrequency, lastMs: number | null, nowMs: number = Date.now()): number | null {
  if (f === "never") return null;
  return lastMs === null ? nowMs : lastMs + EVERY[f];
}
