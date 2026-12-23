import type { SqlDriver } from "../../db/driver.js";

/**
 * Every weigh-in, wherever it came from: one typed by hand (manual_measurements, kind weight) or
 * one synced from the scale (health_samples). The owner can correct or remove a synced one: that
 * goes in weight_corrections (schema 0019) and wins over the synced value, also after the next
 * sync, which writes the synced row again. Everything that reads weight goes through here.
 */

export const WEIGHT_METRICS = ["body_weightInGrams", "weight", "body_weight"] as const;

export interface WeighIn {
  /** "m:" and the measurement id, or "s:" and the synced sample key as JSON. */
  key: string;
  kg: number;
  day: string;
  atMs: number;
  source: "manual" | "synced";
  /** A synced weigh-in the owner changed. */
  corrected: boolean;
}

const toKg = (v: number, unit: string | null, fallback: "kg" | "g") => {
  const u = (unit ?? fallback).toLowerCase();
  if (u.startsWith("g")) return v / 1000;
  if (u === "lb" || u === "lbs") return v * 0.45359237;
  return v;
};

const sampleKey = (r: { source: string; device: string; metric: string; external_id: string }) =>
  `s:${JSON.stringify([r.source, r.device, r.metric, r.external_id])}`;

export function parseSampleKey(key: string): { source: string; device: string; metric: string; externalId: string } {
  const parts: unknown = key.startsWith("s:") ? JSON.parse(key.slice(2)) : null;
  if (!Array.isArray(parts) || parts.length !== 4 || !parts.every((p) => typeof p === "string")) throw new Error("Not a synced weigh-in");
  return { source: parts[0], device: parts[1], metric: parts[2], externalId: parts[3] };
}

/** Weigh-ins between two local days, oldest first, with the owner's corrections applied. */
export async function listWeighIns(db: SqlDriver, from: string, to: string): Promise<WeighIn[]> {
  const manual = await db.all<{ id: string; v: number; unit: string | null; day: string; at: number }>(
    `SELECT id, value_num AS v, unit, local_day AS day, measured_at_ms AS at FROM manual_measurements
     WHERE deleted_at IS NULL AND kind = 'weight' AND value_num IS NOT NULL AND local_day BETWEEN ? AND ?`,
    [from, to],
  );
  const synced = await db.all<{
    source: string;
    device: string;
    metric: string;
    external_id: string;
    v: number;
    unit: string | null;
    day: string;
    at: number;
    fixed: number | null;
    fixed_kg: number | null;
    fixed_at: number | null;
    fixed_day: string | null;
  }>(
    `SELECT h.source, h.device, h.metric, h.external_id, h.value_num AS v, h.unit, h.local_day AS day, h.start_ms AS at,
       c.id IS NOT NULL AS fixed, c.value_kg AS fixed_kg, c.measured_at_ms AS fixed_at, c.local_day AS fixed_day
     FROM health_samples h
     LEFT JOIN weight_corrections c ON c.deleted_at IS NULL AND c.source = h.source AND c.device = h.device AND c.metric = h.metric AND c.external_id = h.external_id
     WHERE h.metric IN ('body_weightInGrams', 'weight', 'body_weight') AND h.value_num IS NOT NULL
       AND COALESCE(c.local_day, h.local_day) BETWEEN ? AND ?`,
    [from, to],
  );
  const out: WeighIn[] = manual.map((m) => ({ key: `m:${m.id}`, kg: toKg(m.v, m.unit, "kg"), day: m.day, atMs: m.at, source: "manual", corrected: false }));
  for (const s of synced) {
    if (s.fixed && s.fixed_kg === null) continue; // removed by the owner
    out.push({
      key: sampleKey(s),
      kg: s.fixed ? s.fixed_kg! : toKg(s.v, s.unit, "g"),
      day: s.fixed_day ?? s.day,
      atMs: s.fixed_at ?? s.at,
      source: "synced",
      corrected: Boolean(s.fixed),
    });
  }
  // By day first: a weigh-in typed for a day counts for that day, whatever time it was saved.
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.atMs - b.atMs || a.key.localeCompare(b.key));
}

/** The latest weigh-in on or before a day. */
export async function latestWeighIn(db: SqlDriver, onOrBefore: string): Promise<WeighIn | null> {
  const all = await listWeighIns(db, "0000-01-01", onOrBefore);
  return all.at(-1) ?? null;
}
