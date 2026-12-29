/**
 * Stands in for src/platform/openDatabase.ts when the screens are captured (scripts/screens):
 * an in-memory sql.js database with the real migrations and a month of invented data, so every
 * screen has something to show. Never part of the app build.
 */
import initSqlJs from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import type { SqlDriver, SqlValue } from "../../src/db/driver";
import { migrate } from "../../src/db/migrate";
import { migrations } from "../../src/db/migrations";
import { seedDemo } from "./demoSeed";

export const DB_NAME = "health";

let opening: Promise<{ db: SqlDriver; applied: number[] }> | null = null;

export function openDatabase(): Promise<{ db: SqlDriver; applied: number[] }> {
  opening ??= open();
  return opening;
}

async function open() {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const raw = new SQL.Database();
  const db: SqlDriver = {
    async exec(sql) {
      raw.exec(sql);
    },
    async run(sql, params: SqlValue[] = []) {
      raw.run(sql, params as never);
    },
    async all<T>(sql: string, params: SqlValue[] = []) {
      const st = raw.prepare(sql);
      st.bind(params as never);
      const out: T[] = [];
      while (st.step()) out.push(st.getAsObject() as T);
      st.free();
      return out;
    },
  };
  const applied = await migrate(db, migrations);
  await seedDemo(db);
  return { db, applied };
}
