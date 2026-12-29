import assert from "node:assert/strict";
import test from "node:test";
import { fmtPace } from "../src/domain/me/workouts";

test("pace per km", () => {
  assert.equal(fmtPace(39 * 60, 5600), "6:58 /km");
  assert.equal(fmtPace(600, null), null);
});
