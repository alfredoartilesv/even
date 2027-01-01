import { z } from "zod";
import { withTransaction } from "../../db/tx.js";
import type { SqlDriver } from "../../db/driver.js";
import type { DataClass } from "./consent.js";
import { hhmm, kcal, plural, type WriteTool } from "./actions.js";
import { day, tool, type ToolDefinition } from "./tools.js";

/**
 * Garmin's calorie readings, one per sync (energy_snapshots), as the health connector's tools.
 * A sync that ran before the watch had reached Garmin keeps a stale total, and the next sync a
 * jump: a vertical step in Today's burned line (the owner, 1 Jan 2027). The owner finds the
 * reading with calorie_readings and removes it with delete_calorie_readings; the line then goes
 * straight from the reading before to the one after. Garmin itself is never touched.
 *
 * The delete is one of the connector's edit tools (claude.connector_edits, editActions.ts): a soft
 * delete the owner can undo in Even, logged in agent_actions like the others.
 */

const MAX_IDS = 50;

interface Reading {
  id: string;
  local_day: string;
  synced_at_ms: number;
  total_kcal: number | null;
  active_kcal: number | null;
  steps: number | null;
}

const COLS = "id, local_day, synced_at_ms, total_kcal, active_kcal, steps";

/** A read tool of the connector, shaped as tools.ts's. */
export const calorieReadingsTool: {
  definition: ToolDefinition;
  dataClass: DataClass;
  run(db: SqlDriver, input: unknown): Promise<{ result: unknown; summary: string }>;
} = {
  dataClass: "raw",
  definition: tool(
    "calorie_readings",
    "What Garmin said had been burned so far at each sync of one day, oldest first: id, when it was synced (UTC), total, active kcal and steps. Today's burned line is drawn through these. A reading far below the next one, taken before the watch had reached Garmin, draws a vertical step: remove it with delete_calorie_readings.",
    { day: { type: "string", description: "Local calendar day, YYYY-MM-DD" } },
  ),
  async run(db, input) {
    const p = z.object({ day }).parse(input);
    const rows = await db.all<Reading>(`SELECT ${COLS} FROM energy_snapshots WHERE local_day = ? AND deleted_at IS NULL ORDER BY synced_at_ms`, [p.day]);
    const readings = rows.map((r) => ({
      id: r.id,
      synced_at_utc: new Date(r.synced_at_ms).toISOString().slice(0, 16),
      total_kcal: r.total_kcal,
      active_kcal: r.active_kcal,
      steps: r.steps,
    }));
    return { result: { day: p.day, readings }, summary: `Calorie readings, ${p.day} (${readings.length})` };
  },
};

const line = (r: Reading, tz: string) => `${r.local_day} ${hhmm(r.synced_at_ms, tz)}: ${kcal(r.total_kcal)} burned so far`;

export const deleteCalorieReadingsTool: WriteTool = {
  definition: tool(
    "delete_calorie_readings",
    "Remove readings from Today's burned line (ids from calorie_readings), such as a stale one that draws a vertical step. Only Even's copy: Garmin keeps its data, and the next sync adds a new reading. It can be undone in Even. The owner confirms first.",
    { reading_ids: { type: "array", items: { type: "string" }, description: `1 to ${MAX_IDS} reading ids` } },
  ),
  async prepare(ctx, input) {
    const p = z.object({ reading_ids: z.array(z.string().min(1)).min(1).max(MAX_IDS) }).parse(input);
    const unique = [...new Set(p.reading_ids)];
    const rows = await ctx.db.all<Reading>(
      `SELECT ${COLS} FROM energy_snapshots WHERE deleted_at IS NULL AND id IN (${unique.map(() => "?").join(",")}) ORDER BY synced_at_ms`,
      unique,
    );
    const missing = unique.filter((id) => !rows.some((r) => r.id === id));
    if (missing.length) throw new Error(`No calorie reading with id ${missing.join(", ")} (it may be removed: check calorie_readings)`);
    return {
      tool: "delete_calorie_readings",
      summary: `Remove ${plural(rows.length, "calorie reading")}`,
      lines: rows.map((r) => line(r, ctx.timeZone)),
      async apply() {
        await withTransaction(ctx.db, async () => {
          for (const r of rows) await ctx.db.run("UPDATE energy_snapshots SET deleted_at = ?, updated_at = ? WHERE id = ?", [ctx.now, ctx.now, r.id]);
        });
        return {
          result: { deleted: rows.length },
          rows: rows.map((r) => ({ op: "restore" as const, table: "energy_snapshots" as const, id: r.id, stamp: ctx.now })),
        };
      },
    };
  },
};
