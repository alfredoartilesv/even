import test from "node:test";
import assert from "node:assert/strict";
import { insertGoal } from "../src/domain/journal/journal";
import { GOAL_TEMPLATES } from "../src/domain/me/goalTemplates";
import { goalProgress, listGoals } from "../src/domain/me/goals";
import { addTrip } from "../src/domain/mealprep/spending";
import { upsertSamples } from "../src/domain/metrics/samples";
import type { SampleInput } from "../src/domain/sync/types";
import { migratedDb } from "./helpers";

const TZ = "Europe/Madrid";
const TODAY = "2026-10-28"; // a Wednesday
const NOW = Date.parse("2026-10-28T12:00:00Z");
const stamp = { createdBy: "user" as const, deviceId: "dev" };
const at = (day: string) => Date.parse(`${day}T07:00:00Z`);

function activity(id: string, day: string, type: string, distM: number): SampleInput[] {
  const base = { source: "garmin", externalId: `activity:${id}`, device: "Garmin", startMs: at(day), endMs: at(day) + 1_800_000, offsetMin: 60 } as const;
  return [
    { ...base, metric: "activity_activityType", valueText: type },
    { ...base, metric: "activity_durationInSeconds", valueNum: 1800 },
    { ...base, metric: "activity_distanceInMeters", valueNum: distM },
  ];
}

async function goalFor(db: Awaited<ReturnType<typeof migratedDb>>["db"], id: string, value: number) {
  const t = GOAL_TEMPLATES.find((x) => x.id === id)!;
  await insertGoal(db, t.build(value, "2026-10-01"), stamp);
  const g = (await listGoals(db, TODAY)).find((x) => x.title === t.build(value, "2026-10-01").title)!;
  return goalProgress(db, g, TODAY);
}

test("runs and km goals count this week's runs only, not walks or last week", async () => {
  const { db } = await migratedDb();
  await upsertSamples(db, [
    ...activity("1", "2026-10-26", "running", 5000),
    ...activity("2", "2026-10-27", "trail_running", 8000),
    ...activity("3", "2026-10-27", "walking", 3000),
    ...activity("4", "2026-10-22", "running", 10000),
  ]);
  const runs = await goalFor(db, "runs", 3);
  assert.equal(runs?.current, 2);
  assert.equal(runs?.status, "behind");
  const km = await goalFor(db, "run_km", 12);
  assert.equal(km?.current, 13000);
  assert.equal(km?.status, "met");
});

test("the grocery goal adds this month's trips and is over once past the amount", async () => {
  const { db } = await migratedDb();
  await addTrip(db, { shop: "Shop A", amount: 120, day: "2026-10-03", timeZone: TZ }, "user", NOW);
  await addTrip(db, { shop: "Shop B", amount: 95.5, day: "2026-10-20", timeZone: TZ }, "user", NOW);
  await addTrip(db, { shop: "Shop A", amount: 80, day: "2026-09-29", timeZone: TZ }, "user", NOW);
  const p = await goalFor(db, "groceries", 200);
  assert.equal(p?.current, 215.5);
  assert.equal(p?.status, "missed");
});
