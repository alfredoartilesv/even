import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Recovery } from "../src/screens/dashboard/Recovery";
import { ringCaption } from "../src/screens/dashboard/DashboardScreen";
import { BalanceRing } from "../src/ui/charts";
import type { Dashboard } from "../src/domain/dashboard/dashboard";

const total = (v: number | null) => ({ total: v });
const dash = (sleep: number | null, score: number | null, high: number | null, low: number | null, rhr: number | null) =>
  ({
    body: { sleep: total(sleep), sleepScore: total(score), bodyBatteryHigh: total(high), bodyBatteryLow: total(low), restingHr: total(rhr) },
  }) as unknown as Dashboard;

test("before the first meal Today leads with last night: a title and one sentence putting sleep, Body Battery and resting heart rate together", () => {
  const html = renderToStaticMarkup(h(Recovery, { d: dash(7 * 3600 + 5 * 60, 82, 76, 20, 52), weekRestingHr: 52.4, lead: true }));
  assert.match(html, /<h2 id="last-night">Last night<\/h2>/);
  assert.match(html, /7 h 05 of sleep, score 82\. Body Battery charged to 76\. Resting heart rate 52, about your 7-day average\./);
  assert.match(html, /class="today-tiles recovery"/, "the tiles stay under the sentence");
});

test("the morning card with nothing from the watch says last night comes in with the next sync", () => {
  const html = renderToStaticMarkup(h(Recovery, { d: dash(null, null, null, null, null), weekRestingHr: null, lead: true }));
  assert.match(html, /Last night/);
  assert.match(html, /It comes in with the next sync\./);
});

test("once something is eaten the recovery card is only its row of tiles, with no title or sentence", () => {
  const html = renderToStaticMarkup(h(Recovery, { d: dash(7 * 3600, 80, 70, 20, 55), weekRestingHr: 52, lead: false }));
  assert.match(html, /^<section class="card today-tiles recovery" aria-label="Recovery">/);
  assert.doesNotMatch(html, /Last night|recovery-line/);
});

test("the calorie ring says what it counts down from: kcal left of the day's target", () => {
  assert.equal(ringCaption(2300), `kcal left of ${(2300).toLocaleString()}`);
  assert.equal(ringCaption(null), "kcal left");
  const html = renderToStaticMarkup(h(BalanceRing, { eaten: 1210, target: 2300, caption: ringCaption(2300) }));
  assert.match(html, new RegExp(`kcal left of ${(2300).toLocaleString()}`));
  assert.match(renderToStaticMarkup(h(BalanceRing, { eaten: 2500, target: 2300, caption: ringCaption(2300) })), /kcal over target/);
});
