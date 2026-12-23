import { addDays } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import { alcoholTotals, drinkKcalByDay, getCurrency, latestWeight, type AlcoholTotals, type Weight } from "../alcohol/alcohol";
import { listDayNotes, type DayNote } from "../journal/entries";
import { getNutritionTargets, nutritionRange } from "../food/food";
import { loadStock } from "../mealprep/mealPrep";
import { spending } from "../mealprep/spending";
import { listWorkouts } from "../me/workouts";
import { metricsDays } from "../metrics/queries";

/**
 * The Dashboard's numbers for a day, a week (the seven days up to the day picked) or a month (the 30 days up to it): one row per day,
 * then for each figure the total and the daily average. Averages divide by the days that have
 * data, so a week with two days synced is not pulled down by five empty ones. Days after today
 * are left out of the current week or month.
 */

export type Span = "day" | "week" | "month";
/**
 * What can be loaded: a span, or "last7", the seven days up to the anchor. A week is those seven
 * days too (the owner's choice, 9 Nov 2026): a Monday week held only Monday, so on a Monday every
 * chart stood empty. "last7" stays as the name the day view's charts use. A month is the 30 days
 * up to the anchor for the same reason (the owner's choice, 14 Nov 2026).
 */
export type LoadSpan = Span | "last7";

/** Synced daily metrics the dashboard reads (the Garmin sync and the Garmin export import use the same names). */
export const DASH_METRICS = {
  steps: "daily_steps",
  /** Everything burned: resting (BMR) plus active. */
  burned: "daily_totalKilocalories",
  active: "daily_activeKilocalories",
} as const;

/**
 * Recovery and body numbers from the watch, as the Garmin sync, the export and Apple Health store
 * them. HRV is Garmin's overnight average, else Apple's SDNN; intensity minutes count vigorous
 * twice, as Garmin does.
 */
export const BODY_METRICS = {
  restingHr: "daily_restingHeartRateInBeatsPerMinute",
  sleep: "sleep_durationInSeconds",
  sleepScore: "sleep_overallSleepScore",
  hrv: "hrv_lastNightAvg",
  hrvSdnn: "hrv_sdnnAvg",
  bodyBatteryHigh: "dailyBodyBattery_highestValue",
  bodyBatteryLow: "dailyBodyBattery_lowestValue",
  stress: "daily_averageStressLevel",
  moderate: "daily_moderateIntensityDurationInSeconds",
  vigorous: "daily_vigorousIntensityDurationInSeconds",
  distance: "daily_distanceInMeters",
} as const;

export type BodyKey = "restingHr" | "sleep" | "sleepScore" | "hrv" | "bodyBatteryHigh" | "bodyBatteryLow" | "stress" | "intensityMin" | "distance";

/** A body number over the span (total and daily average), and one value a day for its trend line. */
export interface BodyFigure extends Figure {
  trend: (number | null)[];
}

/** Days of trend a single day shows: the two weeks up to it. */
export const DAY_TREND_DAYS = 14;

export interface DashDay {
  day: string;
  steps: number | null;
  burnedKcal: number | null;
  activeKcal: number | null;
  /** Food plus drinks; null when neither was logged. */
  eatenKcal: number | null;
  drinkKcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  /** Meal prep portions eaten; null when none. */
  prepPortions: number | null;
  workouts: number;
  workoutS: number;
}

export interface Figure {
  total: number | null;
  /** Total over days with data. */
  avg: number | null;
  daysWithData: number;
}

export interface Dashboard {
  span: LoadSpan;
  from: string;
  /** Last day of the span, clipped to today. Before from when the span is in the future. */
  to: string;
  days: DashDay[];
  steps: Figure;
  burned: Figure;
  active: Figure;
  eaten: Figure;
  drinks: Figure;
  protein: Figure;
  carbs: Figure;
  fat: Figure;
  /** Eaten minus burned, over the days that have both. */
  balance: Figure;
  prep: Figure;
  workouts: { count: number; durationS: number };
  /** Drinks, standard drinks, drinking days and their cost in the span. */
  alcohol: AlcoholTotals;
  /** Meal prep portions in the fridge and freezer now (not per span). */
  stock: { portions: number; batches: number };
  /** What the supermarket cost in the span (logged shops), in the app currency. */
  groceries: { total: number; trips: number; currency: string };
  /** The live daily targets: calories (at most), protein, carbs, fat and steps; null when none is set. */
  targets: { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null; steps: number | null };
  /** The check-ins of the span: the notes (newest first), mood and energy (1-5) as figures, and the latest weight on or before its last day. */
  journal: { notes: DayNote[]; mood: Figure; energy: Figure; weight: Weight | null };
  /** Recovery and body numbers. Trends run over the span, or for a day over the 14 days up to it. */
  body: Record<BodyKey, BodyFigure>;
  /** The days the trends cover. */
  trendDays: string[];
  /** Steps and calories burned one value a day over trendDays, so a single day shows the two weeks before it. */
  activityTrend: { steps: (number | null)[]; burned: (number | null)[]; active: (number | null)[] };
}

/** Days in each span that runs up to its anchor. */
const SPAN_DAYS = { week: 7, last7: 7, month: 30 } as const;

/** First and last day of the span that holds anchor: the day itself, or the 7 or 30 days up to it. */
export function spanRange(span: LoadSpan, anchor: string): { from: string; to: string } {
  if (span === "day") return { from: anchor, to: anchor };
  return { from: addDays(anchor, 1 - SPAN_DAYS[span]), to: anchor };
}

/**
 * The day to pin the Dashboard to, or null when that day's span is the current one: null follows
 * today, so the screen moves on by itself after midnight; a past span stays where the owner put it.
 */
export function pinnedAnchor(span: Span, day: string, today: string): string | null {
  const r = spanRange(span, day);
  return r.from <= today && today <= r.to ? null : day;
}

/** The anchor of the previous (-1) or next (+1) span. */
export function shiftSpan(span: Span, anchor: string, dir: 1 | -1): string {
  return addDays(anchor, (span === "day" ? 1 : SPAN_DAYS[span]) * dir);
}

/** Total and per-day average of the non-null values. */
export function figure(values: (number | null)[]): Figure {
  const have = values.filter((v): v is number => v !== null);
  const total = have.length ? have.reduce((a, b) => a + b, 0) : null;
  return { total, avg: total === null ? null : total / have.length, daysWithData: have.length };
}

export async function loadDashboard(db: SqlDriver, span: LoadSpan, anchor: string, today: string): Promise<Dashboard> {
  const range = spanRange(span, anchor);
  return loadDashboardRange(db, span, range.from, range.to, today);
}

/** The same numbers for any run of days (2.0: 4 weeks, a chosen range, a year). Days after today are left out. */
export async function loadDashboardRange(db: SqlDriver, span: LoadSpan, from: string, upTo: string, today: string): Promise<Dashboard> {
  const to = upTo > today ? today : upTo;
  const trendFrom = span === "day" ? addDays(from, -(DAY_TREND_DAYS - 1)) : from;
  const [daily, food, drinks, prep, workouts, stock, nutrition, stepGoal, notes, weight, groceries, currency, alcohol] = await Promise.all([
    // One query for every synced number: each is a call to the native plugin.
    metricsDays(db, [...Object.values(DASH_METRICS), ...Object.values(BODY_METRICS)], trendFrom, to),
    from <= to ? nutritionRange(db, from, to) : Promise.resolve([]),
    drinkKcalByDay(db, from, to),
    prepPortionsByDay(db, from, to),
    listWorkouts(db, from, to),
    loadStock(db),
    getNutritionTargets(db),
    dailyStepGoal(db, today),
    from <= to ? listDayNotes(db, from, to) : Promise.resolve([]),
    latestWeight(db, from <= to ? to : from),
    spending(db, from, to),
    getCurrency(db),
    alcoholTotals(db, from, to),
  ]);
  const steps = daily.get(DASH_METRICS.steps)!;
  const burned = daily.get(DASH_METRICS.burned)!;
  const active = daily.get(DASH_METRICS.active)!;
  const foodBy = new Map(food.map((f) => [f.day, f]));

  const days: DashDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const f = foodBy.get(d);
    const foodKcal = f && f.entries > 0 ? (f.calories ?? 0) : null;
    const drinkKcal = drinks.get(d) ?? null;
    const ws = workouts.filter((w) => w.day === d);
    days.push({
      day: d,
      steps: steps.values.get(d) ?? null,
      burnedKcal: burned.values.get(d) ?? null,
      activeKcal: active.values.get(d) ?? null,
      eatenKcal: foodKcal === null && drinkKcal === null ? null : (foodKcal ?? 0) + (drinkKcal ?? 0),
      drinkKcal,
      proteinG: f && f.entries > 0 ? f.proteinG : null,
      carbsG: f && f.entries > 0 ? f.carbsG : null,
      fatG: f && f.entries > 0 ? f.fatG : null,
      prepPortions: prep.get(d) ?? null,
      workouts: ws.length,
      workoutS: ws.reduce((s, w) => s + (w.durationS ?? 0), 0),
    });
  }

  const col = <K extends keyof DashDay>(k: K) => days.map((d) => d[k] as number | null);

  const trendDays: string[] = [];
  for (let d = trendFrom; d <= to; d = addDays(d, 1)) trendDays.push(d);
  const m = (k: keyof typeof BODY_METRICS) => daily.get(BODY_METRICS[k])!.values;
  const perDay: Record<BodyKey, (day: string) => number | null> = {
    restingHr: (d) => m("restingHr").get(d) ?? null,
    sleep: (d) => m("sleep").get(d) ?? null,
    sleepScore: (d) => m("sleepScore").get(d) ?? null,
    hrv: (d) => m("hrv").get(d) ?? m("hrvSdnn").get(d) ?? null,
    bodyBatteryHigh: (d) => m("bodyBatteryHigh").get(d) ?? null,
    bodyBatteryLow: (d) => m("bodyBatteryLow").get(d) ?? null,
    stress: (d) => m("stress").get(d) ?? null,
    intensityMin: (d) => {
      const mod = m("moderate").get(d);
      const vig = m("vigorous").get(d);
      return mod === undefined && vig === undefined ? null : ((mod ?? 0) + 2 * (vig ?? 0)) / 60;
    },
    distance: (d) => m("distance").get(d) ?? null,
  };
  const body = Object.fromEntries(
    (Object.keys(perDay) as BodyKey[]).map((k) => [k, { ...figure(days.map((d) => perDay[k](d.day))), trend: trendDays.map(perDay[k]) }]),
  ) as Record<BodyKey, BodyFigure>;

  return {
    span,
    from,
    to,
    days,
    steps: figure(col("steps")),
    burned: figure(col("burnedKcal")),
    active: figure(col("activeKcal")),
    eaten: figure(col("eatenKcal")),
    drinks: figure(col("drinkKcal")),
    protein: figure(col("proteinG")),
    carbs: figure(col("carbsG")),
    fat: figure(col("fatG")),
    balance: figure(days.map((d) => (d.eatenKcal !== null && d.burnedKcal !== null ? d.eatenKcal - d.burnedKcal : null))),
    prep: figure(col("prepPortions")),
    workouts: { count: workouts.length, durationS: workouts.reduce((s, w) => s + (w.durationS ?? 0), 0) },
    alcohol,
    stock: { portions: stock.reduce((s, b) => s + b.left, 0), batches: stock.length },
    groceries: { total: groceries.total, trips: groceries.trips, currency },
    targets: { kcal: nutrition.calories, protein: nutrition.proteinG, carbs: nutrition.carbsG, fat: nutrition.fatG, steps: stepGoal },
    journal: { notes, mood: figure(notes.map((n) => n.mood)), energy: figure(notes.map((n) => n.energy)), weight },
    body,
    trendDays,
    activityTrend: {
      steps: trendDays.map((d) => steps.values.get(d) ?? null),
      burned: trendDays.map((d) => burned.values.get(d) ?? null),
      active: trendDays.map((d) => active.values.get(d) ?? null),
    },
  };
}

/** The newest live "steps a day" goal (at least N), or null. */
async function dailyStepGoal(db: SqlDriver, today: string): Promise<number | null> {
  const [g] = await db.all<{ target_num: number }>(
    `SELECT target_num FROM goals
     WHERE deleted_at IS NULL AND target_kind = 'sample' AND metric = ? AND period = 'day' AND comparator = '>='
       AND target_num IS NOT NULL AND start_day <= ? AND (end_day IS NULL OR end_day >= ?)
     ORDER BY start_day DESC, created_at DESC LIMIT 1`,
    [DASH_METRICS.steps, today, today],
  );
  return g?.target_num ?? null;
}

/** Meal prep portions eaten per local day. */
async function prepPortionsByDay(db: SqlDriver, from: string, to: string): Promise<Map<string, number>> {
  const rows = await db.all<{ day: string; n: number }>(
    `SELECT m.local_day AS day, SUM(m.portions) AS n FROM meal_prep_moves m
     JOIN meal_prep_batches b ON b.id = m.batch_id AND b.deleted_at IS NULL
     WHERE m.deleted_at IS NULL AND m.kind = 'eat' AND m.local_day BETWEEN ? AND ?
     GROUP BY m.local_day`,
    [from, to],
  );
  return new Map(rows.map((r) => [r.day, r.n]));
}
