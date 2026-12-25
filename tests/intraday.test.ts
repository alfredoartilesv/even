import test from "node:test";
import assert from "node:assert/strict";
import { burnedLine, clockOf, intradayEnergy } from "../src/domain/dashboard/intraday";
import { localDayStart } from "../src/core/tz";

const TZ = "UTC";
const at = (h: number, m = 0) => Date.UTC(2026, 10, 13, h, m);

test("a past day: eaten steps up at each meal's time, burned spreads the day total over 24 hours", () => {
  const pts = intradayEnergy(
    "2026-11-13",
    TZ,
    [
      { atMs: at(9), kcal: 412 },
      { atMs: at(14, 52), kcal: 990 },
      { atMs: at(20), kcal: 180 },
    ],
    2400,
    null,
  );
  assert.equal(pts.length, 25, "midnight to midnight, one point an hour");
  assert.deepEqual(pts[0], { minute: 0, eaten: 0, burned: 0 });
  assert.equal(pts[9].eaten, 412, "breakfast counts from 09:00");
  assert.equal(pts[14].eaten, 412, "lunch at 14:52 is not there yet at 14:00");
  assert.equal(pts[15].eaten, 1402);
  assert.deepEqual(pts[24], { minute: 1440, eaten: 1582, burned: 2400 });
  assert.equal(pts[12].burned, 1200, "half the day, half the burn");
});

test("today ends at now, burned reaching the watch's total so far there; no watch number, no burned line", () => {
  const now = at(15, 30);
  const pts = intradayEnergy("2026-11-13", TZ, [{ atMs: at(15, 10), kcal: 500 }], 1860, now);
  const last = pts[pts.length - 1];
  assert.equal(last.minute, 930, "a last point at 15:30");
  assert.deepEqual([last.eaten, last.burned], [500, 1860]);
  assert.equal(pts[15].eaten, 0, "the 15:10 meal comes after the 15:00 point");
  assert.equal(intradayEnergy("2026-11-13", TZ, [], null, now)[3].burned, null);
  const early = intradayEnergy("2026-11-13", TZ, [], 1000, at(20, 7)).map((p) => p.minute);
  assert.deepEqual(early.slice(-2), [19 * 60, 20 * 60 + 7], "a now 7 minutes past the hour takes that hour's place");
  assert.equal(clockOf(930), "15:30");
  assert.equal(clockOf(1440), "00:00");
});

test("a past day's burned line ends at midnight on the day's final total, even when its last sync was in the evening", () => {
  const { startMs } = localDayStart("2026-10-20", "Europe/Madrid");
  const snaps = [
    { atMs: startMs + 9 * 3_600_000, totalKcal: 900 },
    { atMs: startMs + 21 * 3_600_000, totalKcal: 2100 },
  ];
  const evenly = intradayEnergy("2026-10-20", "Europe/Madrid", [], 2600, null);
  assert.deepEqual(burnedLine(snaps, startMs, 2600, evenly, false), [
    [0, 0],
    [540, 900],
    [1260, 2100],
    [1440, 2600],
  ]);
  // Today stops at the last sync: the rest of the day has not happened yet.
  assert.deepEqual(burnedLine(snaps, startMs, 2100, evenly, true).at(-1), [1260, 2100]);
  // No snapshots: the total spread evenly, as before.
  assert.deepEqual(burnedLine([], startMs, 2600, evenly, false).at(-1), [1440, 2600]);
});

test("a workout's calories land on its own hours, the rest of the day's burn spread over the other minutes", () => {
  const startMs = localDayStart("2026-11-13", TZ).startMs;
  const evenly = intradayEnergy("2026-11-13", TZ, [], 2640, null);
  // A one-hour run at 18:00 that burned 600 kcal, no sync during the day.
  const run = { startMs: at(18), durationS: 3600, kcal: 600 };
  const line = burnedLine([], startMs, 2640, evenly, false, [run]);
  const atMin = (m: number) => line.find((p) => p[0] === m)?.[1];
  // The other 2040 kcal over the other 1380 minutes: about 1.48 a minute, so about 1597 by 18:00.
  assert.deepEqual(line[0], [0, 0]);
  assert.equal(atMin(18 * 60), 1597);
  assert.equal(atMin(19 * 60), 2197, "the run's 600 kcal between 18:00 and 19:00");
  assert.deepEqual(line.at(-1), [1440, 2640]);
  // With a sync at 21:00, the run is placed inside the climb from midnight to that sync.
  const synced = burnedLine([{ atMs: at(21), totalKcal: 2300 }], startMs, 2640, evenly, false, [run]);
  assert.deepEqual(synced.at(-1), [1440, 2640]);
  assert.equal(synced.find((p) => p[0] === 19 * 60)![1] - synced.find((p) => p[0] === 18 * 60)![1], 600);
  // Workouts that add up to more than the climb share it, and the line still ends on the total.
  const big = burnedLine([], startMs, 500, intradayEnergy("2026-11-13", TZ, [], 500, null), false, [run]);
  assert.deepEqual(big.at(-1), [1440, 500]);
  assert.equal(big.find((p) => p[0] === 18 * 60)![1], 0, "nothing before the run");
  // No workout with a start time: the line is what it was.
  assert.deepEqual(burnedLine([], startMs, 2640, evenly, false, [{ startMs: null, durationS: 3600, kcal: 600 }]).at(-1), [1440, 2640]);
});
