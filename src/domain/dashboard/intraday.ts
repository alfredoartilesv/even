import { localDayStart } from "../../core/tz";

/** One point of a day's eaten-against-burned chart: an hour of the day, or the current time. */
export interface EnergyPoint {
  /** Minutes after the day's local midnight. */
  minute: number;
  /** Food and drinks logged up to this time, kcal. */
  eaten: number;
  /** The watch's burn up to this time: its day total spread evenly (see intradayEnergy). */
  burned: number | null;
}

/**
 * A day's calories eaten against burned, hour by hour (the owner's ask, 14 Nov 2026). Eaten adds
 * each meal and drink at the time it was logged. The watch only gives a day total for burned
 * (so far, on the current day), so burned grows evenly from midnight to that total: across the
 * whole day for a past one, up to now for today, with a last point at now. Null burned means the
 * watch has no number for the day.
 */
export function intradayEnergy(
  day: string,
  timeZone: string,
  logged: { atMs: number; kcal: number }[],
  burnedTotal: number | null,
  nowMs: number | null,
): EnergyPoint[] {
  const { startMs } = localDayStart(day, timeZone);
  // Today ends at now; a past day at its last hour (24 points after midnight).
  const endMin = nowMs === null ? 24 * 60 : Math.max(0, Math.min(24 * 60, Math.floor((nowMs - startMs) / 60_000)));
  const minutes: number[] = [];
  for (let m = 0; m <= endMin; m += 60) minutes.push(m);
  if (minutes[minutes.length - 1] !== endMin) {
    // The chart spaces points evenly, so a now just past the hour would draw its few minutes as a
    // whole step: then now takes that hour's place.
    if (minutes.length > 1 && endMin - minutes[minutes.length - 1] < 30) minutes.pop();
    minutes.push(endMin);
  }
  const sorted = [...logged].sort((a, b) => a.atMs - b.atMs);
  return minutes.map((minute) => {
    const at = startMs + minute * 60_000;
    const eaten = sorted.reduce((sum, e) => (e.atMs <= at ? sum + e.kcal : sum), 0);
    const burned = burnedTotal === null ? null : endMin === 0 ? 0 : (burnedTotal * minute) / endMin;
    return { minute, eaten: Math.round(eaten), burned: burned === null ? null : Math.round(burned) };
  });
}

/** A workout as the burned line needs it: when it started, how long it lasted, what it burned. */
export interface BurnSession {
  startMs: number | null;
  durationS: number | null;
  kcal: number | null;
}

/**
 * The burned line as [minute, kcal] points: what each sync left (energy_snapshots), from 0 at
 * midnight, when there are snapshots, else the day total spread from midnight to the end. A past
 * day's last sync is often hours before midnight, and the watch sends the rest of the day after
 * it, so a past day's line ends at midnight on the day's final total: without it the line stopped
 * short of the total shown, and the day looked as if it never finished syncing (the owner, 25 Dec
 * 2026).
 *
 * Garmin's Personal API gives no burn by the hour (its epoch and chart endpoints answer 404,
 * checked 25 Dec 2026), only day totals, and each activity's start, length and calories. So
 * between two known points the line climbs by each workout's calories over that workout's own
 * minutes, and the rest of the climb is spread over the minutes without one: a run at 18:00 shows
 * as a steep stretch at 18:00 even when the phone synced only at night (the owner, 25 Dec 2026).
 * A workout's calories include what the body burns at rest meanwhile, as Garmin counts them, so
 * nothing is counted twice. When the workouts add up to more than the climb, they share it.
 */
export function burnedLine(
  snaps: { atMs: number; totalKcal: number | null }[],
  startMs: number,
  burnedTotal: number | null,
  evenly: EnergyPoint[],
  isToday: boolean,
  sessions: BurnSession[] = [],
): [number, number][] {
  const day = 24 * 60;
  const kept = snaps
    .filter((x) => x.totalKcal !== null)
    .map((x) => [Math.round((x.atMs - startMs) / 60_000), x.totalKcal!] as [number, number])
    .filter(([m]) => m >= 0 && m <= day);
  const spread = evenly.filter((p) => p.burned !== null).map((p) => [p.minute, p.burned!] as [number, number]);
  const rate = sessionRates(sessions, startMs);
  if (kept.length === 0 && (rate === null || spread.length < 2)) return spread;
  const anchors: [number, number][] = kept.length ? [[0, 0], ...kept] : [spread[0], spread[spread.length - 1]];
  const [lastMin] = anchors[anchors.length - 1];
  if (kept.length && !isToday && burnedTotal !== null && lastMin < day) anchors.push([day, burnedTotal]);
  if (rate === null) return anchors;
  const line: [number, number][] = [anchors[0]];
  for (let i = 1; i < anchors.length; i++) line.push(...climb(anchors[i - 1], anchors[i], rate));
  return line;
}

/** kcal a minute from the workouts, for each minute of the day; null when no workout falls in it. */
function sessionRates(sessions: BurnSession[], startMs: number): number[] | null {
  const day = 24 * 60;
  const rate: number[] = Array.from({ length: day }, () => 0);
  let any = false;
  for (const s of sessions) {
    if (s.startMs === null || !s.durationS || !s.kcal || s.durationS <= 0 || s.kcal <= 0) continue;
    const from = (s.startMs - startMs) / 60_000;
    const mins = s.durationS / 60;
    const a = Math.max(0, Math.floor(from));
    const b = Math.min(day, Math.ceil(from + mins));
    if (b <= a) continue;
    // Over every minute it touches, so one that began before midnight brings only its share.
    const perMin = s.kcal / Math.max(1, Math.ceil(from + mins) - Math.floor(from));
    for (let m = a; m < b; m++) rate[m] += perMin;
    any = true;
  }
  return any ? rate : null;
}

/** The points from one known point to the next, workouts first, the rest evenly over the other minutes. */
function climb([m0, k0]: [number, number], [m1, k1]: [number, number], rate: number[]): [number, number][] {
  const delta = k1 - k0;
  let act = 0;
  let free = 0;
  for (let m = m0; m < m1; m++) {
    if (rate[m] > 0) act += rate[m];
    else free++;
  }
  if (delta <= 0 || act <= 0) return [[m1, k1]];
  const scale = act >= delta || free === 0 ? delta / act : 1;
  const base = scale < 1 || free === 0 ? 0 : (delta - act) / free;
  const out: [number, number][] = [];
  let k = k0;
  let prev: number | null = null;
  for (let m = m0; m < m1; m++) {
    const inc = rate[m] > 0 ? rate[m] * scale : base;
    // A point only where the slope changes, so the path stays short.
    if (prev !== null && Math.abs(inc - prev) > 1e-9) out.push([m, Math.round(k)]);
    prev = inc;
    k += inc;
  }
  out.push([m1, k1]);
  return out;
}

/** "09:00" for a point's minute after midnight. */
export const clockOf = (minute: number) => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
