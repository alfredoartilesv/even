import test from "node:test";
import assert from "node:assert/strict";
import { restingHrVsAverage, usualRange, usualSentence, vsUsual, USUAL_MIN_DAYS } from "../src/domain/metrics/usual";

test("the usual range is the middle half of the owner's days", () => {
  const u = usualRange([50, 51, 52, 53, 54, 55, 56, 57, 58]);
  assert.deepEqual(u, { low: 52, high: 56, days: 9 });
});

test("with fewer than a week of days there is no usual range, rather than a guess", () => {
  assert.equal(usualRange(Array.from({ length: USUAL_MIN_DAYS - 1 }, (_, i) => 50 + i)), null);
  assert.notEqual(usualRange(Array.from({ length: USUAL_MIN_DAYS }, (_, i) => 50 + i)), null);
});

test("days with no number do not count toward the range", () => {
  assert.equal(usualRange([50, NaN, 51, Infinity, 52, 53, 54, 55]), null, "six real days are not enough");
  assert.equal(usualRange([50, NaN, 51, 52, 53, 54, 55, 56])?.days, 7);
});

test("a value is below, within or above the usual range, edges included in it", () => {
  const u = { low: 52, high: 56, days: 30 };
  assert.equal(vsUsual(51.9, u), "below");
  assert.equal(vsUsual(52, u), "within");
  assert.equal(vsUsual(56, u), "within");
  assert.equal(vsUsual(57, u), "above");
});

test("a resting heart rate within a beat of the week's average reads as usual", () => {
  assert.equal(restingHrVsAverage(51, 52), "within");
  assert.equal(restingHrVsAverage(49, 52), "below");
  assert.equal(restingHrVsAverage(55, 52), "above");
  assert.equal(restingHrVsAverage(null, 52), null);
  assert.equal(restingHrVsAverage(51, null), null);
});

const bpm = (v: number) => `${Math.round(v)} bpm`;

test("a watch number says where it sits against the owner's usual range, and what that range is", () => {
  const u = { low: 52, high: 56, days: 30 };
  assert.equal(
    usualSentence("Resting heart rate", 54, u, { format: bpm }),
    "Resting heart rate 54 bpm, within your usual range (52 bpm–56 bpm, the middle half of your last 30 days).",
  );
  assert.match(usualSentence("Resting heart rate", 60, u, { format: bpm }), /, above your usual range \(/);
  assert.match(usualSentence("Resting heart rate", 48, u, { format: bpm }), /, below your usual range \(/);
});

test("a day still going says its number is so far today", () => {
  assert.match(usualSentence("Steps", 4000, { low: 8000, high: 11000, days: 20 }, { partial: true, format: String }), /^Steps 4000 so far today, below/);
});

test("with too few days the sentence says the usual range is not known yet, rather than guessing", () => {
  assert.equal(usualSentence("Steps", 4000, null, { format: String }), "Steps 4000. Not enough days yet to know your usual range.");
});
