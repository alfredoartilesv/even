import { diskMigrations, nodeDb } from "../scripts/lib/nodeDb";
import { migrate, type Migration } from "../src/db/migrate";
import type { SqlDriver } from "../src/db/driver";

/** In-memory SQLite behind the same SqlDriver interface the app uses. */
export function memoryDriver() {
  return nodeDb(":memory:");
}

/** The real migration files from src/db/migrations. */
let cached: Migration[] | null = null;
export function realMigrations(): Migration[] {
  // Read once per test process: most tests build a fresh migrated database.
  cached ??= diskMigrations();
  // Copies, so a test that edits one (CRLF, a failing migration) cannot change the next test's.
  return cached.map((m) => ({ ...m }));
}

export async function migratedDb() {
  const { db, raw } = memoryDriver();
  await migrate(db, realMigrations());
  return { db, raw };
}

/** The stored conversations, newest first (the app no longer lists them: the Coach chat went in 2.0). */
export async function conversations(db: SqlDriver): Promise<{ id: string; title: string | null }[]> {
  return db.all("SELECT id, title FROM chat_conversations WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC");
}
