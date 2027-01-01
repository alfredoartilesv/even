import type { SqlDriver } from "../../db/driver.js";
import { uuidv7 } from "../../core/uuidv7.js";
import { createLogger } from "../../core/log.js";

const log = createLogger("claude.consent");

/**
 * GDPR: health data is special-category data, so each kind of data sent to Claude needs
 * its own explicit consent, kept as history (newest row per scope is in force).
 *
 * - aggregate: the questions themselves, summaries (averages, ranges, trends, counts), goals and
 *   meal plans. Needed for any chat at all.
 * - raw: detailed records: one value per day of a metric, individual food log entries.
 * - note: text the owner wrote (day notes, mood and energy).
 *
 * The Coach chat before 2.0 also sent attached photos and files: their rows in the disclosure log
 * keep the classes "photo" and "file", but nothing sends them any more, so they have no consent.
 */
export type DataClass = "aggregate" | "raw" | "note";
/** A row of the disclosure log, including the Coach chat's photos and files from before 2.0. */
export type DisclosedClass = DataClass | "photo" | "file";
export type ConsentScope = "claude.aggregates" | "claude.raw_series" | "claude.notes";

export const SCOPE_FOR: Record<DataClass, ConsentScope> = {
  aggregate: "claude.aggregates",
  raw: "claude.raw_series",
  note: "claude.notes",
};

/** Text the UI shows when asking. Change a text -> bump its version: older consents to it stop counting. */
export const CONSENT_TEXT: Record<ConsentScope, string> = {
  // Short and plain (the owner's ask, 29 Dec 2026); the same scope as before, so nobody is asked again.
  "claude.aggregates": "Averages, trends and counts, your goals and meal plans. Needed for any answer.",
  "claude.raw_series": "Day-by-day values and single food entries, when Claude asks.",
  "claude.notes": "Day notes, mood and energy, when Claude asks.",
};

/**
 * The health connector (docs/users.md section 10): Claude's own apps (claude.ai, the Claude app),
 * on the owner's Claude plan, reach the data through Even's server instead of this phone, so they
 * have their own consents. The class consents above still decide what each tool may send.
 */
export type ConnectorScope = "claude.connector" | "claude.connector_changes" | "claude.connector_edits";

export const CONNECTOR_TEXT: Record<ConnectorScope, string> = {
  "claude.connector":
    "Claude's apps can ask Even about your data while connected. Even's server opens it only to answer, and what Claude gets follows your Claude plan's terms.",
  "claude.connector_changes": "Food, drinks, meal prep, shopping, measurements, notes and goals. Claude asks first; you can edit or delete them.",
  "claude.connector_edits": "In your food and drink logs, drink types and calorie readings. Claude asks first.",
};

const CONSENT_POLICY_VERSION: Record<ConsentScope | ConnectorScope, string> = {
  // 2026-12-29: the connector instead of the Claude API, and no Undo list (the owner's ask).
  "claude.aggregates": "2026-12-29",
  "claude.raw_series": "2026-10-25",
  "claude.notes": "2026-10-25",
  "claude.connector": "2026-10-31",
  "claude.connector_changes": "2026-12-29",
  // 2027-01-01: also the calorie readings (delete_calorie_readings), so the owner is asked again.
  "claude.connector_edits": "2027-01-01",
};

export const ALL_SCOPES = Object.keys(CONSENT_TEXT) as ConsentScope[];

export async function hasConsent(db: SqlDriver, scope: ConsentScope | ConnectorScope): Promise<boolean> {
  // Tie-break on rowid (insertion order): UUIDv7 ids are not ordered within one millisecond.
  const rows = await db.all<{ granted: number; policy_version: string }>(
    `SELECT granted, policy_version FROM consents
     WHERE scope = ? AND deleted_at IS NULL
     ORDER BY decided_at_ms DESC, rowid DESC LIMIT 1`,
    [scope],
  );
  const r = rows[0];
  return r !== undefined && r.granted === 1 && r.policy_version === CONSENT_POLICY_VERSION[scope];
}

export async function recordConsent(
  db: SqlDriver,
  scope: ConsentScope | ConnectorScope,
  granted: boolean,
  deviceId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  await db.run(
    `INSERT INTO consents (id, scope, granted, decided_at_ms, policy_version, created_at, updated_at, origin_device_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [uuidv7(nowMs), scope, granted ? 1 : 0, nowMs, CONSENT_POLICY_VERSION[scope], nowMs, nowMs, deviceId],
  );
  log.info("consent recorded", { scope, granted, policy: CONSENT_POLICY_VERSION[scope] });
}

export async function consentStatus(db: SqlDriver): Promise<Record<ConsentScope, boolean>> {
  const out = {} as Record<ConsentScope, boolean>;
  for (const s of ALL_SCOPES) out[s] = await hasConsent(db, s);
  return out;
}
