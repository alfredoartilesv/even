import type { SqlDriver } from "../../db/driver";

/**
 * How much this device's database holds, in bytes, for Privacy and data's one line (the owner's
 * ask, 29 Dec 2026: the size only, not a count per table). Pages in use times the page size.
 */
export async function dataBytes(db: SqlDriver): Promise<number> {
  const [count] = await db.all<{ page_count: number }>("PRAGMA page_count");
  const [size] = await db.all<{ page_size: number }>("PRAGMA page_size");
  return Number(count?.page_count ?? 0) * Number(size?.page_size ?? 0);
}

/** 1.4 MB, 820 KB: the size in everyday units. */
export function fmtBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
