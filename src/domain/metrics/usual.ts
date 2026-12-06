/**
 * What a watch number means against the owner's own days (the UX audit, 6 Dec 2026): Garmin, Oura
 * and WHOOP show each metric against a normal range, Even showed a bare value. Worked out on the
 * device from the days already synced; nothing is sent anywhere.
 */

/** Fewer days than this and a "usual" range would be guesswork, so none is given. */
export const USUAL_MIN_DAYS = 7;

export interface Usual {
  /** The middle half of the days: the 25th to the 75th percentile. */
  low: number;
  high: number;
  /** How many days it was worked out from. */
  days: number;
}

/** Linear interpolation between the two nearest ranks, as spreadsheets' PERCENTILE does. */
function percentile(sorted: number[], p: number): number {
  const at = (sorted.length - 1) * p;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/** The owner's usual range from earlier days (leave the day being judged out), or null with too few days. */
export function usualRange(values: number[]): Usual | null {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length < USUAL_MIN_DAYS) return null;
  const sorted = [...finite].sort((a, b) => a - b);
  return { low: percentile(sorted, 0.25), high: percentile(sorted, 0.75), days: finite.length };
}

export type VsUsual = "below" | "within" | "above";

export function vsUsual(value: number, usual: Usual): VsUsual {
  return value < usual.low ? "below" : value > usual.high ? "above" : "within";
}

/**
 * Today's resting heart rate against the week's average, for Today's morning card. Within a beat
 * is the usual noise of the measurement, so it reads as usual.
 */
export function restingHrVsAverage(today: number | null, average: number | null): VsUsual | null {
  if (today === null || average === null) return null;
  const diff = today - average;
  return Math.abs(diff) <= 1 ? "within" : diff < 0 ? "below" : "above";
}

/**
 * One plain sentence for a watch number's page in Activity: the value, then where it sits against
 * the owner's usual range and what that range is, so "54" means something without a lookup.
 */
export function usualSentence(
  label: string,
  value: number,
  usual: Usual | null,
  { partial = false, format }: { partial?: boolean; format: (v: number) => string },
): string {
  const head = `${label} ${format(value)}${partial ? " so far today" : ""}`;
  if (!usual) return `${head}. Not enough days yet to know your usual range.`;
  return `${head}, ${vsUsual(value, usual)} your usual range (${format(usual.low)}–${format(usual.high)}, the middle half of your last ${usual.days} days).`;
}
