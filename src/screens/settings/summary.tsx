import { useEffect, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import { lastBackupSaved } from "../../domain/backup/backup";
import { backupIsDue, getBackupFrequency, type BackupFrequency } from "../../domain/backup/schedule";
import { loadTargets, type DailyTargets } from "../../domain/me/targets";
import { loadIdentity, loadProfile } from "../../domain/settings/profile";
import type { SecretStore } from "../../domain/settings/secrets";
import { garminConnection } from "../../domain/sync/garminConnect";
import { today } from "../../ui/common";

export const PLATFORM: Record<string, string> = { android: "Android", web: "Browser" };

/** Where each settings page stands, in a few words, for the menu rows and the wide overview. */
interface SettingsSummary {
  name: string | null;
  photo: string | null;
  heightCm: number | null;
  /** The last day with a mood or energy, for How I feel's row. */
  lastCheckIn: string | null;
  calorieTarget: number | null;
  /** Every daily target (the overview's Profile card lists them). */
  targets: DailyTargets;
  garmin: "connected" | "not_connected" | "needs_attention";
  lastBackupMs: number | null;
  backupFrequency: BackupFrequency;
  schema: number | null;
}

export function useSettingsSummary(db: SqlDriver, secrets: SecretStore, version: number): SettingsSummary | null {
  const [s, setS] = useState<SettingsSummary | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([
      loadIdentity(db),
      loadTargets(db, today()),
      garminConnection(db, secrets).catch(() => null),
      lastBackupSaved(db),
      db.all<{ user_version: number }>("PRAGMA user_version"),
      getBackupFrequency(db),
      loadProfile(db),
      db.all<{ day: string }>("SELECT MAX(local_day) AS day FROM day_notes WHERE deleted_at IS NULL AND (mood IS NOT NULL OR energy IS NOT NULL)"),
    ]).then(([who, targets, garmin, backup, v, backupFrequency, profile, check]) => {
      if (!live) return;
      setS({
        name: who.name,
        photo: who.photo,
        heightCm: profile.heightCm,
        lastCheckIn: check[0]?.day ?? null,
        calorieTarget: targets.kcal,
        targets,
        garmin: garmin?.status ?? "not_connected",
        lastBackupMs: backup,
        backupFrequency,
        schema: Number(v[0]?.user_version ?? 0) || null,
      });
    });
    return () => void (live = false);
  }, [db, secrets, version]);
  return s;
}

/** The menu nudges when a backup is due at the owner's chosen frequency (Never: no nudge). */
export const backupDue = (s: SettingsSummary, nowMs: number = Date.now()) => backupIsDue(s.backupFrequency, s.lastBackupMs, nowMs);
