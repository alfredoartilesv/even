import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MetricDetailPanel, SyncedNumbers } from "../src/screens/dashboard/SyncedNumbers";
import type { DayValue } from "../src/domain/metrics/queries";
import { addDays } from "../src/core/tz";

const noop = () => {};
const row = (metric: string, value: number, over: Partial<DayValue> = {}): DayValue => ({
  metric,
  label: metric,
  category: "heart",
  device: "Forerunner",
  value,
  unit: null,
  readings: 1,
  partial: false,
  ...over,
});
const DAY = "2026-12-06";

test("Activity's watch numbers are buttons that open their page, none open at first", () => {
  const html = renderToStaticMarkup(
    h(SyncedNumbers, { db: {} as never, day: DAY, metrics: [row("daily_restingHeartRateInBeatsPerMinute", 54), row("hrv_lastNightAvg", 48)] }),
  );
  assert.equal((html.match(/<button type="button" class="synced-cell" aria-expanded="false"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /metric-detail/);
});

test("a watch number's page shows its last 30 days and where the day sits against the usual range", () => {
  const values = new Map<string, number>();
  for (let i = 1; i < 30; i++) values.set(addDays(DAY, -i), 50 + (i % 9));
  values.set(DAY, 54);
  const html = renderToStaticMarkup(
    h(MetricDetailPanel, { row: row("daily_restingHeartRateInBeatsPerMinute", 54, { label: "Resting heart rate" }), day: DAY, values, onClose: noop }),
  );
  assert.match(html, /Resting heart rate, last 30 days/);
  assert.match(html, /Resting heart rate [^<]*54[^<]*, within your usual range \([^<]*the middle half of your last 29 days\)\./);
  assert.match(html, /aria-label="Close Resting heart rate"/);
});

test("a watch number with under a week of earlier days says its usual range is not known yet", () => {
  const html = renderToStaticMarkup(
    h(MetricDetailPanel, { row: row("daily_steps", 4000, { label: "Steps", partial: true }), day: DAY, values: new Map([[DAY, 4000]]), onClose: noop }),
  );
  assert.match(html, /Steps [^<]* so far today\. Not enough days yet to know your usual range\./);
});
