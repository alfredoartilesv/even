import type { SqlDriver } from "../../db/driver";

/** One food or drink entry found by Food's search; a tap opens its day. */
export interface LoggedHit {
  kind: "food" | "drink";
  id: string;
  name: string;
  day: string;
  atMs: number;
  kcal: number | null;
}

/** LIKE treats % and _ as wildcards: what the owner types is matched as written. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Everything logged whose name (or a food's notes) has the words typed, newest first (2.0 Food
 * search). Every word must match, in any order, so "rice chicken" finds "Chicken rice bowl".
 */
export async function searchLogged(db: SqlDriver, query: string, limit = 50): Promise<LoggedHit[]> {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return [];
  const where = (cols: string) => words.map(() => `lower(${cols}) LIKE ? ESCAPE '\\'`).join(" AND ");
  const args = words.map(like);
  const [food, drinks] = await Promise.all([
    db.all<{ id: string; name: string; day: string; at: number; kcal: number | null }>(
      `SELECT id, name, local_day AS day, eaten_at_ms AS at, calories AS kcal FROM food_entries
       WHERE deleted_at IS NULL AND ${where("name || ' ' || COALESCE(notes, '')")} ORDER BY eaten_at_ms DESC LIMIT ?`,
      [...args, limit],
    ),
    db.all<{ id: string; name: string; day: string; at: number; kcal: number | null }>(
      `SELECT id, name, local_day AS day, drunk_at_ms AS at, calories AS kcal FROM drink_entries
       WHERE deleted_at IS NULL AND ${where("name")} ORDER BY drunk_at_ms DESC LIMIT ?`,
      [...args, limit],
    ),
  ]);
  return [...food.map((r) => ({ kind: "food" as const, ...r })), ...drinks.map((r) => ({ kind: "drink" as const, ...r }))]
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map((r) => ({ kind: r.kind, id: r.id, name: r.name, day: r.day, atMs: r.at, kcal: r.kcal }));
}
