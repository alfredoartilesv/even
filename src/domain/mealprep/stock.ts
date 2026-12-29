import { addDays } from "../../core/tz.js";

/**
 * Meal prep stock, folded from a batch and its portion moves.
 * Pure functions: the data layer (./mealPrep.ts) loads rows and calls these.
 */

export type MoveKind = "freeze" | "thaw" | "eat" | "discard";
export type Location = "fridge" | "freezer";

export interface BatchInfo {
  id: string;
  mealPrepId: string;
  name: string;
  tags: string[];
  cookedAtMs: number;
  /** Local day the batch was cooked. */
  localDay: string;
  portions: number;
  fridgeDays: number;
  freezerDays: number;
  thawHours: number;
  /** Days a thawed portion keeps in the fridge, from the owner's setting; unset: the recipe's fridge days. */
  thawedDays?: number | null;
}

export interface Move {
  id: string;
  batchId: string;
  atMs: number;
  localDay: string;
  kind: MoveKind;
  fromLoc: Location;
  portions: number;
}

interface FridgeLot {
  portions: number;
  /** When the lot can be eaten: cooking time, or thaw start + thaw_hours. */
  readyAtMs: number;
  /** Last local day the lot is good to eat. */
  eatBy: string;
  thawed: boolean;
}

interface FreezerLot {
  portions: number;
  frozenDay: string;
  /** Last local day of good quality in the freezer. */
  bestBefore: string;
}

export interface BatchStock {
  batch: BatchInfo;
  fridge: FridgeLot[];
  freezer: FreezerLot[];
  fridgeCount: number;
  freezerCount: number;
  eaten: number;
  discarded: number;
  /** Portions still in the fridge or the freezer. */
  left: number;
  /** Portions moves asked for that were not in stock (only possible after a merge of two devices). */
  overdrawn: number;
}

/** Whole days a portion takes to thaw, rounded up. */
const thawDays = (thawHours: number) => Math.ceil(thawHours / 24);

const byEatBy = (a: FridgeLot, b: FridgeLot) => (a.eatBy < b.eatBy ? -1 : a.eatBy > b.eatBy ? 1 : a.readyAtMs - b.readyAtMs);
const byFrozen = (a: FreezerLot, b: FreezerLot) => (a.frozenDay < b.frozenDay ? -1 : a.frozenDay > b.frozenDay ? 1 : 0);

/** Take n portions out of lots in the given order, mutating them. Returns how many were missing. */
function take<L extends { portions: number }>(lots: L[], n: number, order: (a: L, b: L) => number, pick?: (l: L) => boolean): { taken: L[]; missing: number } {
  const taken: L[] = [];
  let need = n;
  for (const lot of [...lots].sort(order)) {
    if (need === 0) break;
    if (lot.portions === 0 || (pick && !pick(lot))) continue;
    const k = Math.min(lot.portions, need);
    lot.portions -= k;
    need -= k;
    taken.push({ ...lot, portions: k });
  }
  return { taken, missing: need };
}

/**
 * Replay the moves of one batch. All portions start in the fridge on the cooking day.
 * Portions always leave in the order that wastes least: the fridge lot that goes off first,
 * the oldest freezer lot. Eating prefers lots that are ready (already defrosted).
 */
export function foldBatch(batch: BatchInfo, moves: Move[]): BatchStock {
  let fridge: FridgeLot[] = [{ portions: batch.portions, readyAtMs: batch.cookedAtMs, eatBy: addDays(batch.localDay, batch.fridgeDays), thawed: false }];
  let freezer: FreezerLot[] = [];
  let eaten = 0;
  let discarded = 0;
  let overdrawn = 0;

  const ordered = moves.filter((m) => m.batchId === batch.id).sort((a, b) => a.atMs - b.atMs || (a.id < b.id ? -1 : 1));
  for (const m of ordered) {
    if (m.kind === "freeze") {
      const { taken, missing } = take(fridge, m.portions, byEatBy);
      const n = m.portions - missing;
      overdrawn += missing;
      if (n > 0 && taken.length) {
        freezer.push({ portions: n, frozenDay: m.localDay, bestBefore: addDays(m.localDay, batch.freezerDays) });
      }
    } else if (m.kind === "thaw") {
      const { missing } = take(freezer, m.portions, byFrozen);
      const n = m.portions - missing;
      overdrawn += missing;
      if (n > 0) {
        fridge.push({
          portions: n,
          readyAtMs: m.atMs + batch.thawHours * 3_600_000,
          eatBy: addDays(m.localDay, thawDays(batch.thawHours) + (batch.thawedDays ?? batch.fridgeDays)),
          thawed: true,
        });
      }
    } else if (m.kind === "eat") {
      let { missing } = take(fridge, m.portions, byEatBy, (l) => l.readyAtMs <= m.atMs);
      if (missing) missing = take(fridge, missing, byEatBy).missing; // eaten half-thawed: still gone
      eaten += m.portions - missing;
      overdrawn += missing;
    } else {
      const { missing } = m.fromLoc === "freezer" ? take(freezer, m.portions, byFrozen) : take(fridge, m.portions, byEatBy);
      discarded += m.portions - missing;
      overdrawn += missing;
    }
    fridge = fridge.filter((l) => l.portions > 0);
    freezer = freezer.filter((l) => l.portions > 0);
  }

  const fridgeCount = fridge.reduce((s, l) => s + l.portions, 0);
  const freezerCount = freezer.reduce((s, l) => s + l.portions, 0);
  return {
    batch,
    fridge: fridge.sort(byEatBy),
    freezer: freezer.sort(byFrozen),
    fridgeCount,
    freezerCount,
    eaten,
    discarded,
    left: fridgeCount + freezerCount,
    overdrawn,
  };
}

/** How many portions a move can take right now. Moves beyond this are refused before writing. */
export function available(stock: BatchStock, kind: MoveKind, fromLoc: Location): number {
  if (kind === "thaw" || (kind === "discard" && fromLoc === "freezer")) return stock.freezerCount;
  return stock.fridgeCount;
}

export interface ThawAdvice {
  /** Day to take the portions out of the freezer and put them in the fridge. */
  day: string;
  /** The day they are for. */
  forDay: string;
  batchId: string;
  name: string;
  portions: number;
  /** The right day to start was already past: defrost now, they will be ready late. */
  late: boolean;
}
