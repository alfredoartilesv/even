import { diskMigrations, nodeDb } from "../scripts/lib/nodeDb";
import { migrate, type Migration } from "../src/db/migrate";
import { logAgentAction, WRITE_TOOLS_BY_NAME, type ActionContext, type PreparedAction } from "../src/domain/claude/actions";
import { EDIT_TOOLS_BY_NAME } from "../src/domain/claude/editActions";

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

/** Prepares a write or edit tool's change as the health connector does, without applying it. Throws what Claude would be told. */
export async function proposeTool(ctx: ActionContext, name: string, input: unknown): Promise<PreparedAction> {
  const t = WRITE_TOOLS_BY_NAME.get(name) ?? EDIT_TOOLS_BY_NAME.get(name);
  if (!t) throw new Error(`no tool ${name}`);
  return t.prepare(ctx, input);
}

/** What the health connector does with a write or edit tool once the owner allows it: prepare, apply, log. */
export async function applyTool(
  ctx: ActionContext,
  name: string,
  input: unknown,
  now = ctx.now,
): Promise<{ id: string; proposal: PreparedAction; result: unknown }> {
  const c = { ...ctx, now };
  const proposal = await proposeTool(c, name, input);
  const applied = await proposal.apply();
  const id = await logAgentAction(c.db, {
    conversationId: null,
    tool: name,
    summary: proposal.summary,
    input,
    status: "applied",
    rows: applied.rows,
    deviceId: ctx.deviceId,
    now,
  });
  return { id, proposal, result: applied.result };
}
