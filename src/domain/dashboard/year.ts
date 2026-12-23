import type { SqlDriver } from "../../db/driver.js";
import { listDrinks } from "../alcohol/alcohol.js";
import { listWeighIns } from "../me/weight.js";
import { listWorkouts } from "../me/workouts.js";
import type { DashDay } from "./dashboard.js";

/** A record of the year that has a day: tapping it opens that day. */
export interface YearRecord {
  value: number;
  day: string;
}

/** What the Year view shows (canvas, board Year): the weight change and the year's records. */
export interface YearSummary {
  weight: { firstKg: number; lastKg: number; since: string } | null;
  steps: { total: number; perDay: number } | null;
  /** Longest run of days at or over the steps goal, and the day it ended. */
  streak: { days: number; to: string; goal: number } | null;
  running: { km: number; runs: number; longestKm: number; longestDay: string } | null;
  mostSteps: YearRecord | null;
  highestDay: YearRecord | null;
  onTarget: { days: number; of: number } | null;
  drinks: { count: number; daysWithout: number };
  mostEaten: { name: string; times: number } | null;
}

/**
 * The year's summary from the days already loaded (steps, calories) and the weigh-ins, runs, drinks
 * and food names of the same days. Days run from the first one with data to today.
 */
export async function loadYearSummary(
  db: SqlDriver,
  days: DashDay[],
  opts: { from: string; to: string; stepsGoal: number; kcalTarget: number | null },
): Promise<YearSummary> {
  const { from, to } = opts;
  const [weighIns, workouts, drinks, foods] = await Promise.all([
    listWeighIns(db, from, to),
    listWorkouts(db, from, to),
    listDrinks(db, from, to),
    db.all<{ name: string; n: number }>(
      `SELECT name, COUNT(*) AS n FROM food_entries WHERE deleted_at IS NULL AND local_day BETWEEN ? AND ?
       GROUP BY lower(name) ORDER BY n DESC, MAX(eaten_at_ms) DESC LIMIT 1`,
      [from, to],
    ),
  ]);
  const ws = [...weighIns].sort((a, b) => a.atMs - b.atMs);
  const stepDays = days.filter((d) => d.steps !== null);
  let run = 0;
  let best = 0;
  let bestEnd = "";
  for (const d of days) {
    run = (d.steps ?? 0) >= opts.stepsGoal ? run + 1 : 0;
    if (run > best) {
      best = run;
      bestEnd = d.day;
    }
  }
  const runs = workouts.filter((w) => w.sport === "running" && w.distanceM);
  const longest = [...runs].sort((a, b) => (b.distanceM ?? 0) - (a.distanceM ?? 0))[0];
  const top = (k: "steps" | "eatenKcal") =>
    days.reduce<YearRecord | null>((m, d) => (d[k] !== null && (m === null || d[k]! > m.value) ? { value: d[k]!, day: d.day } : m), null);
  const eaten = days.filter((d) => d.eatenKcal !== null);
  const drinkDays = new Set(drinks.map((d) => d.localDay));
  return {
    weight: ws.length > 1 ? { firstKg: ws[0].kg, lastKg: ws[ws.length - 1].kg, since: ws[0].day } : null,
    steps: stepDays.length ? { total: stepDays.reduce((a, d) => a + d.steps!, 0), perDay: stepDays.reduce((a, d) => a + d.steps!, 0) / stepDays.length } : null,
    streak: best > 0 ? { days: best, to: bestEnd, goal: opts.stepsGoal } : null,
    running: runs.length
      ? { km: runs.reduce((a, w) => a + w.distanceM! / 1000, 0), runs: runs.length, longestKm: longest.distanceM! / 1000, longestDay: longest.day }
      : null,
    mostSteps: top("steps"),
    highestDay: top("eatenKcal"),
    onTarget: opts.kcalTarget !== null && eaten.length ? { days: eaten.filter((d) => d.eatenKcal! <= opts.kcalTarget!).length, of: eaten.length } : null,
    drinks: { count: drinks.length, daysWithout: days.filter((d) => !drinkDays.has(d.day)).length },
    mostEaten: foods[0] ? { name: foods[0].name, times: foods[0].n } : null,
  };
}
