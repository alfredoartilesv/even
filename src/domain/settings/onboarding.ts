import type { SqlDriver } from "../../db/driver";
import { getSetting, setSetting } from "../../db/settings";
import { loadProfile } from "./profile";
import { loadClaudeKey, loadGarminKey, type SecretStore } from "./secrets";

/**
 * First run (screens/start/FirstRun): Connect, then About you and Targets, once per install. An
 * install that already has a profile or a key never sees it, so phones set up before 0.7 skip it.
 * Device-local: app_settings syncs only the profile.
 */
const FIRST_RUN_KEY = "onboarding.done";

export async function needsFirstRun(db: SqlDriver, secrets: SecretStore): Promise<boolean> {
  if ((await getSetting(db, FIRST_RUN_KEY)) !== null) return false;
  const [profile, garmin, claude] = await Promise.all([loadProfile(db), loadGarminKey(secrets), loadClaudeKey(secrets)]);
  return !profile.name && profile.heightCm === null && !profile.birthDate && !garmin && !claude;
}

export async function finishFirstRun(db: SqlDriver, nowMs: number = Date.now()): Promise<void> {
  await setSetting(db, FIRST_RUN_KEY, String(nowMs), nowMs);
}
