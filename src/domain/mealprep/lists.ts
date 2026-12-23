import { withTransaction } from "../../db/tx.js";
import { localDateTimeToMs, localDay, tzOffsetMinutes } from "../../core/tz.js";
import { uuidv7 } from "../../core/uuidv7.js";
import type { SqlDriver } from "../../db/driver.js";
import { deviceId } from "../../db/settings.js";
import { createLogger } from "../../core/log.js";
import { addShoppingItem, type ShoppingItem } from "./shopping.js";
import { MAX_AMOUNT } from "./spending.js";

const log = createLogger("mealprep.lists");

/**
 * Several shopping lists, each with a name (schema 0019). Items saved before 2.0 have no list:
 * they show as one list called "Shopping" (id null), so nothing on the old list is lost. A trip
 * keeps what was bought on it (shopping_trip_items), copied from the ticked items at checkout.
 */

export const DEFAULT_LIST_NAME = "Shopping";

export interface ShoppingList {
  /** null: the items saved before lists had names. */
  id: string | null;
  name: string;
  /** Items still to buy. */
  open: number;
  total: number;
  createdAt: number;
}

export async function listLists(db: SqlDriver): Promise<ShoppingList[]> {
  const named = await db.all<{ id: string; name: string; open: number | null; total: number | null; created_at: number }>(
    `SELECT l.id, l.name, l.created_at,
       (SELECT COUNT(*) FROM shopping_list_items i WHERE i.list_id = l.id AND i.deleted_at IS NULL AND i.checked = 0) AS open,
       (SELECT COUNT(*) FROM shopping_list_items i WHERE i.list_id = l.id AND i.deleted_at IS NULL) AS total
     FROM shopping_lists l WHERE l.deleted_at IS NULL ORDER BY l.created_at DESC`,
  );
  const [old] = await db.all<{ open: number | null; total: number; first: number | null }>(
    `SELECT SUM(CASE WHEN checked = 0 THEN 1 ELSE 0 END) AS open, COUNT(*) AS total, MIN(created_at) AS first
     FROM shopping_list_items WHERE deleted_at IS NULL AND list_id IS NULL`,
  );
  const out: ShoppingList[] = named.map((r) => ({ id: r.id, name: r.name, open: r.open ?? 0, total: r.total ?? 0, createdAt: r.created_at }));
  if (old && old.total > 0) out.push({ id: null, name: DEFAULT_LIST_NAME, open: old.open ?? 0, total: old.total, createdAt: old.first ?? 0 });
  return out;
}

/** The list Today shows: the newest one with something left to buy, or null. */
export async function openList(db: SqlDriver): Promise<ShoppingList | null> {
  return (await listLists(db)).find((l) => l.open > 0) ?? null;
}

export async function listItems(db: SqlDriver, listId: string | null): Promise<ShoppingItem[]> {
  const rows = await db.all<{ id: string; name: string; quantity: number | null; unit: string | null; checked: number }>(
    `SELECT id, name, quantity, unit, checked FROM shopping_list_items
     WHERE deleted_at IS NULL AND list_id IS ? ORDER BY checked, created_at, name COLLATE NOCASE`,
    [listId],
  );
  return rows.map((r) => ({ ...r, checked: r.checked === 1 }));
}

export async function createList(db: SqlDriver, name: string, nowMs: number = Date.now()): Promise<string> {
  const clean = name.trim().replace(/\s+/g, " ") || "New list";
  const id = uuidv7(nowMs);
  await db.run("INSERT INTO shopping_lists (id, name, created_at, updated_at, origin_device_id) VALUES (?, ?, ?, ?, ?)", [
    id,
    clean.slice(0, 60),
    nowMs,
    nowMs,
    await deviceId(db, nowMs),
  ]);
  log.info("shopping list created");
  return id;
}

/** Rename a list. The old unnamed list becomes a named one, taking its items with it. */
export async function renameList(db: SqlDriver, listId: string | null, name: string, nowMs: number = Date.now()): Promise<string> {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new Error("Give the list a name");
  if (listId) {
    await db.run("UPDATE shopping_lists SET name = ?, updated_at = ? WHERE id = ?", [clean.slice(0, 60), nowMs, listId]);
    return listId;
  }
  return withTransaction(db, async () => {
    const id = await createList(db, clean, nowMs);
    await db.run("UPDATE shopping_list_items SET list_id = ?, updated_at = ? WHERE deleted_at IS NULL AND list_id IS NULL", [id, nowMs]);
    return id;
  });
}

/** Delete a list and what is on it. Returns the item ids, for Undo. */
export async function deleteList(db: SqlDriver, listId: string | null, nowMs: number = Date.now()): Promise<string[]> {
  return withTransaction(db, async () => {
    const items = await db.all<{ id: string }>("SELECT id FROM shopping_list_items WHERE deleted_at IS NULL AND list_id IS ?", [listId]);
    await db.run("UPDATE shopping_list_items SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL AND list_id IS ?", [nowMs, nowMs, listId]);
    if (listId) await db.run("UPDATE shopping_lists SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL", [nowMs, nowMs, listId]);
    log.info("shopping list deleted", { items: items.length });
    return items.map((i) => i.id);
  });
}

/** Undo deleteList. */
export async function restoreList(db: SqlDriver, listId: string | null, itemIds: string[], nowMs: number = Date.now()): Promise<void> {
  await withTransaction(db, async () => {
    if (listId) await db.run("UPDATE shopping_lists SET deleted_at = NULL, updated_at = ? WHERE id = ?", [nowMs, listId]);
    for (const id of itemIds) await db.run("UPDATE shopping_list_items SET deleted_at = NULL, updated_at = ? WHERE id = ?", [nowMs, id]);
  });
}

export async function addToList(
  db: SqlDriver,
  listId: string | null,
  item: { name: string; quantity: number | null; unit: string | null; mealPrepId?: string | null },
  nowMs: number = Date.now(),
): Promise<void> {
  await addShoppingItem(db, { ...item, listId }, nowMs);
}

/** A recipe's ingredients as a new list named after it. Returns the list id. */
export async function addRecipeAsList(db: SqlDriver, mealPrepId: string, batches = 1, nowMs: number = Date.now()): Promise<string> {
  return withTransaction(db, async () => {
    const [p] = await db.all<{ name: string }>("SELECT name FROM meal_preps WHERE id = ? AND deleted_at IS NULL", [mealPrepId]);
    if (!p) throw new Error("That recipe is gone");
    const id = await createList(db, p.name, nowMs);
    const rows = await db.all<{ name: string; quantity: number | null; unit: string | null }>(
      "SELECT name, quantity, unit FROM meal_prep_ingredients WHERE meal_prep_id = ? AND deleted_at IS NULL ORDER BY sort_order",
      [mealPrepId],
    );
    for (const r of rows) await addShoppingItem(db, { ...r, quantity: r.quantity === null ? null : r.quantity * batches, mealPrepId, listId: id }, nowMs);
    log.info("recipe added as a list", { lines: rows.length });
    return id;
  });
}

export interface Checkout {
  listId: string | null;
  shop: string;
  amount: number | null;
  /** Local day it was paid; today by default. */
  day?: string;
  timeZone: string;
  /** Delete the list after, with what was not bought (the default). Off keeps what is left. */
  deleteList: boolean;
}

export interface CheckoutResult {
  tripId: string;
  /** What checkout deleted, for Undo. */
  itemIds: string[];
  listDeleted: boolean;
}

/** Pay for a list: a trip with what was ticked, then the list goes (or only what was bought). */
export async function checkout(db: SqlDriver, c: Checkout, nowMs: number = Date.now()): Promise<CheckoutResult> {
  const shop = c.shop.trim().replace(/\s+/g, " ");
  if (!shop) throw new Error("Which shop?");
  if (shop.length > 60) throw new Error("The shop name is at most 60 characters");
  if (c.amount === null || !Number.isFinite(c.amount) || c.amount <= 0) throw new Error("Enter what you paid");
  if (c.amount > MAX_AMOUNT) throw new Error(`What you paid must be at most ${MAX_AMOUNT.toLocaleString()}`);
  const today = localDay(nowMs, c.timeZone);
  const day = c.day ?? today;
  if (day > today) throw new Error("That day has not happened yet");
  const at = day === today ? nowMs : localDateTimeToMs(day, "12:00", c.timeZone).ms;
  const dev = await deviceId(db, nowMs);
  const tripId = uuidv7(nowMs);

  return withTransaction(db, async () => {
    const items = await db.all<{ id: string; name: string; quantity: number | null; unit: string | null; checked: number }>(
      "SELECT id, name, quantity, unit, checked FROM shopping_list_items WHERE deleted_at IS NULL AND list_id IS ?",
      [c.listId],
    );
    const bought = items.filter((i) => i.checked === 1);
    await db.run(
      `INSERT INTO shopping_trips (id, shop, amount, paid_at_ms, offset_min, local_day, items, notes, created_by, created_at, updated_at, origin_device_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'user', ?, ?, ?)`,
      [tripId, shop, Math.round(c.amount! * 100) / 100, at, tzOffsetMinutes(at, c.timeZone), day, bought.length, nowMs, nowMs, dev],
    );
    for (const [n, b] of bought.entries()) {
      await db.run(
        `INSERT INTO shopping_trip_items (id, trip_id, name, quantity, unit, created_at, updated_at, origin_device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [uuidv7(nowMs + n), tripId, b.name, b.quantity, b.unit, nowMs, nowMs, dev],
      );
    }
    const gone = c.deleteList ? items : bought;
    for (const i of gone) await db.run("UPDATE shopping_list_items SET deleted_at = ?, updated_at = ? WHERE id = ?", [nowMs, nowMs, i.id]);
    if (c.deleteList && c.listId) await db.run("UPDATE shopping_lists SET deleted_at = ?, updated_at = ? WHERE id = ?", [nowMs, nowMs, c.listId]);
    log.info("checkout", { bought: bought.length, left: items.length - bought.length, listDeleted: c.deleteList });
    return { tripId, itemIds: gone.map((i) => i.id), listDeleted: c.deleteList };
  });
}

/** Undo a checkout: the trip goes and the list comes back as it was. */
export async function undoCheckout(db: SqlDriver, r: CheckoutResult, listId: string | null, nowMs: number = Date.now()): Promise<void> {
  await withTransaction(db, async () => {
    await db.run("UPDATE shopping_trips SET deleted_at = ?, updated_at = ? WHERE id = ?", [nowMs, nowMs, r.tripId]);
    await db.run("UPDATE shopping_trip_items SET deleted_at = ?, updated_at = ? WHERE trip_id = ? AND deleted_at IS NULL", [nowMs, nowMs, r.tripId]);
    await restoreList(db, r.listDeleted ? listId : null, r.itemIds, nowMs);
  });
}

export interface TripItem {
  name: string;
  quantity: number | null;
  unit: string | null;
}

export async function tripItems(db: SqlDriver, tripId: string): Promise<TripItem[]> {
  return db.all<TripItem>("SELECT name, quantity, unit FROM shopping_trip_items WHERE trip_id = ? AND deleted_at IS NULL ORDER BY rowid", [tripId]);
}

/** Correct a trip: its shop and what was paid. */
export async function updateTrip(db: SqlDriver, id: string, t: { shop: string; amount: number | null }, nowMs: number = Date.now()): Promise<void> {
  const shop = t.shop.trim().replace(/\s+/g, " ");
  if (!shop) throw new Error("Which shop?");
  if (t.amount === null || !Number.isFinite(t.amount) || t.amount <= 0) throw new Error("Enter what you paid");
  if (t.amount > MAX_AMOUNT) throw new Error(`What you paid must be at most ${MAX_AMOUNT.toLocaleString()}`);
  await db.run("UPDATE shopping_trips SET shop = ?, amount = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL", [
    shop.slice(0, 60),
    Math.round(t.amount * 100) / 100,
    nowMs,
    id,
  ]);
}
