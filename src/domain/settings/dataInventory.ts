import type { SqlDriver } from "../../db/driver";

/**
 * How much this device's database holds, in bytes, for Privacy and data's one line (the owner's
 * ask, 29 Dec 2026: the size only, not a count per table). Pages in use times the page size, or null
 * when the database cannot tell.
 */
export async function dataBytes(db: SqlDriver): Promise<number | null> {
  // One SELECT over the pragma functions: the phone's plugin returns nothing for a bare PRAGMA, which read as 1 KB.
  const [row] = await db.all<{ bytes: number | null }>("SELECT c.page_count * s.page_size AS bytes FROM pragma_page_count() c, pragma_page_size() s");
  const bytes = Number(row?.bytes ?? 0);
  return bytes > 0 ? bytes : null;
}

/** 1.4 MB, 820 KB: the size in everyday units. */
export function fmtBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
