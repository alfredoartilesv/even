import test from "node:test";
import assert from "node:assert/strict";
import { listAgentActions, undoAgentAction, type ActionContext } from "../src/domain/claude/actions";
import { TOOLS_BY_NAME } from "../src/domain/claude/tools";
import { capacitorDriver } from "../src/platform/sqlite";
import { dayFood, listSavedMeals } from "../src/domain/food/food";
import { listMealPreps, loadStock } from "../src/domain/mealprep/mealPrep";
import type { SqlDriver } from "../src/db/driver";
import { migrate } from "../src/db/migrate";
import { addShoppingItem, listShopping } from "../src/domain/mealprep/shopping";
import { fakePlugin } from "./fakePlugin";
import { applyTool, memoryDriver, migratedDb, proposeTool, realMigrations } from "./helpers";

// The write tools Claude reaches through the health connector (src/domain/claude/actions.ts): each one
// checks its input before anything is asked, saves through the app's own functions, and undoes cleanly.
const NOW = Date.UTC(2026, 9, 25, 18, 0, 0); // Sunday 25 Oct 2026, 19:00 in Madrid (+01:00 after DST ended)
const TZ = "Europe/Madrid";
const DEV = "device-1";

async function setup(): Promise<ActionContext> {
  const { db } = await migratedDb();
  return { db, deviceId: DEV, now: NOW, timeZone: TZ };
}

const createdBy = async (db: SqlDriver, table: string, id: string) =>
  (await db.all<{ created_by: string }>(`SELECT created_by FROM ${table} WHERE id = ?`, [id]))[0]?.created_by;

const lunch = {
  name: "Grilled chicken",
  meal: "lunch",
  day: "2026-10-24",
  time: null,
  calories: 330,
  protein_g: 50,
  carbs_g: 0,
  fat_g: 14,
  portion: "about 200 g",
  notes: "Estimated from photo",
};

test("log_food: the proposal reads well, entries go through the food log's own logFood, marked as the assistant's", async () => {
  const ctx = await setup();
  const entries = [lunch, { ...lunch, name: "Rice", day: "2026-10-25", meal: "dinner", calories: 260, protein_g: 5, carbs_g: 57, fat_g: 1, portion: "1 cup" }];
  const { proposal, result } = await applyTool(ctx, "log_food", { entries });
  assert.equal(proposal.summary, "Log 2 food entries (590 kcal)");
  assert.deepEqual(proposal.lines, [
    "2026-10-24 14:00 lunch: Grilled chicken, about 200 g, 330 kcal (P 50 g, C 0 g, F 14 g)",
    "2026-10-25 19:00 dinner: Rice, 1 cup, 260 kcal (P 5 g, C 57 g, F 1 g)",
  ]);
  const [chicken] = await dayFood(ctx.db, "2026-10-24");
  const [rice] = await dayFood(ctx.db, "2026-10-25");
  assert.equal(chicken.name, "Grilled chicken");
  assert.equal(chicken.eatenAtMs, Date.UTC(2026, 9, 24, 12, 0)); // 14:00 at +02:00
  assert.equal(chicken.notes, "Portion: about 200 g. Estimated from photo");
  assert.equal(rice.eatenAtMs, NOW); // today without a time = now
  assert.equal(await createdBy(ctx.db, "food_entries", chicken.id), "assistant");
  assert.equal((result as { saved: number }).saved, 2);
  assert.deepEqual(
    (await listAgentActions(ctx.db))[0].rows.map((r) => r.op),
    ["food", "food"],
  );
});

test("invalid proposals are refused before the owner is asked: future days, absurd values, too many entries", async () => {
  const ctx = await setup();
  const refused = (input: unknown, name = "log_food") =>
    proposeTool(ctx, name, input).then(
      () => "",
      (e: Error) => e.message,
    );
  assert.match(await refused({ entries: [{ ...lunch, day: "2026-10-26" }] }), /in the future/);
  assert.match(await refused({ entries: [{ ...lunch, calories: 9000 }] }), /calories/);
  assert.match(await refused({ entries: Array.from({ length: 21 }, () => lunch) }), /entries/);
  assert.match(await refused({ entries: [{ ...lunch, day: "2026-07-01" }] }), /more than 60 days ago/);
  assert.match(await refused({ batch_id: "nope", action: "eat", portions: 1, from: null, day: "2026-10-25", time: null }, "prep_portions"), /No batch/);
  assert.equal((await listAgentActions(ctx.db)).length, 0, "nothing proposed, nothing logged");
});

const chili = {
  name: "Chicken chili",
  portions: 4,
  fridge_days: 4,
  freezer_days: 90,
  thaw_hours: 24,
  calories: 550,
  protein_g: 45,
  carbs_g: 50,
  fat_g: 15,
  tags: ["Dinner", "high protein"],
  ingredients: [
    { name: "Chicken breast", quantity: 800, unit: "g" },
    { name: "Rice", quantity: 300, unit: "g" },
    { name: "Kidney beans", quantity: 2, unit: "cans" },
  ],
  notes: "Reheat 3 min",
};

test("meal prep end to end through the app's own functions, and every step undoes cleanly", async () => {
  const ctx = await setup();
  const { db } = ctx;
  await addShoppingItem(db, { name: "Rice", quantity: 200, unit: "g" }, NOW - 5000); // the owner's own line

  // 1. Recipe.
  const r1 = await applyTool(ctx, "create_meal_prep", chili);
  const [recipe] = await listMealPreps(db);
  assert.equal(recipe.name, "Chicken chili");
  assert.deepEqual(recipe.tags, ["dinner", "high protein"]); // normalised by saveMealPrep
  assert.equal(await createdBy(db, "meal_preps", recipe.id), "assistant");

  // A second recipe with the same name is refused before asking.
  await assert.rejects(proposeTool(ctx, "create_meal_prep", chili), /already exists/);

  // 2. Ingredients for two batches; rice merges into the owner's line.
  const r2 = await applyTool(ctx, "add_recipe_to_shopping", { recipes: [{ meal_prep_id: recipe.id, batches: 2 }] });
  assert.deepEqual((await listShopping(db)).map((i) => [i.name, i.quantity, i.unit]).sort(), [
    ["Chicken breast", 1600, "g"],
    ["Kidney beans", 4, "cans"],
    ["Rice", 800, "g"],
  ]);

  // 3. Cooked, 1 portion straight to the freezer. 4. Ate one portion: logs food with the recipe's macros.
  const r3 = await applyTool(ctx, "log_cooked_batch", { meal_prep_id: recipe.id, portions: null, frozen: 1, day: "2026-10-25", time: "12:00", notes: null });
  const [batch] = await loadStock(db);
  assert.equal(batch.fridgeCount, 3);
  assert.equal(batch.freezerCount, 1);
  assert.equal(await createdBy(db, "meal_prep_batches", batch.batch.id), "assistant");
  const r4 = await applyTool(ctx, "prep_portions", { batch_id: batch.batch.id, action: "eat", portions: 1, from: null, day: "2026-10-25", time: "14:00" });
  const [ate] = await dayFood(db, "2026-10-25");
  assert.equal(ate.calories, 550);
  assert.equal(ate.fromPrep, true);
  assert.equal(await createdBy(db, "food_entries", ate.id), "assistant");
  assert.equal((await loadStock(db))[0].fridgeCount, 2);

  assert.deepEqual(
    [r1, r2, r3, r4].map((r) => r.proposal.summary),
    [
      'Create meal prep "Chicken chili" (4 portions per batch)',
      "Add the ingredients of 1 recipe to the shopping list",
      "Log a cooked batch of Chicken chili (4 portions)",
      "Eat 1 portion of Chicken chili",
    ],
  );

  // Undo, newest first, each with the app's own undo.
  await undoAgentAction(db, r4.id, NOW + 1);
  assert.equal((await dayFood(db, "2026-10-25")).length, 0);
  assert.equal((await loadStock(db))[0].fridgeCount, 3, "the portion is back in stock");
  await undoAgentAction(db, r3.id, NOW + 2);
  assert.equal((await loadStock(db)).length, 0);
  await undoAgentAction(db, r2.id, NOW + 3);
  assert.deepEqual(
    (await listShopping(db)).map((i) => [i.name, i.quantity]),
    [["Rice", 200]],
    "the owner's rice is back to 200 g, not deleted",
  );
  await undoAgentAction(db, r1.id, NOW + 4);
  assert.equal((await listMealPreps(db)).length, 0);
  await assert.rejects(undoAgentAction(db, r1.id), /Only applied actions/);
});

test("a shopping undo refuses when the owner changed the line since", async () => {
  const ctx = await setup();
  const { db } = ctx;
  const res = await applyTool(ctx, "add_shopping_items", { items: [{ name: "Oats", quantity: 500, unit: "g" }] });
  await addShoppingItem(db, { name: "Rice", quantity: 1, unit: "kg" }, NOW + 1); // unrelated line: fine
  await db.run("UPDATE shopping_list_items SET deleted_at = ? WHERE name = 'Oats'", [NOW + 2]); // the owner removed it
  await undoAgentAction(db, res.id, NOW + 3); // already gone: nothing to do, still fine
  const res2 = await applyTool(ctx, "add_shopping_items", { items: [{ name: "Rice", quantity: 500, unit: "g" }] });
  assert.equal((await listShopping(db)).find((i) => i.name === "Rice")!.quantity, 1500); // merged with the owner's line
  await db.run("UPDATE shopping_list_items SET quantity = 2000 WHERE name = 'Rice'");
  await assert.rejects(undoAgentAction(db, res2.id), /changed since/);
});

test("save a favourite, then log it scaled; undo removes both", async () => {
  const ctx = await setup();
  const { db } = ctx;
  const meal = { name: "Poke bowl", meal: "lunch", calories: 620, protein_g: 35, carbs_g: 70, fat_g: 20, notes: null };
  const res = await applyTool(ctx, "save_meal", meal);
  const [saved] = await listSavedMeals(db);
  assert.equal(saved.name, "Poke bowl");
  assert.equal(await createdBy(db, "saved_meals", saved.id), "assistant");

  const logged = await applyTool(ctx, "log_saved_meal", { saved_meal_id: saved.id, servings: 1.5, meal: null, day: "2026-10-25", time: "13:00" });
  const [entry] = await dayFood(db, "2026-10-25");
  assert.equal(entry.calories, 930);
  assert.equal(entry.savedMealId, saved.id);

  await undoAgentAction(db, logged.id, NOW + 1);
  assert.equal((await dayFood(db, "2026-10-25")).length, 0);
  await undoAgentAction(db, res.id, NOW + 2);
  assert.equal((await listSavedMeals(db)).length, 0);
});

test("undo refuses rows outside the agent's tables, even if the log was tampered with", async () => {
  const ctx = await setup();
  const { db } = ctx;
  const res = await applyTool(ctx, "log_food", { entries: [lunch] });
  const [entry] = await dayFood(db, "2026-10-24");
  await db.run("UPDATE agent_actions SET rows_json = ? WHERE id = ?", [
    JSON.stringify([
      { op: "food", table: "food_entries", id: entry.id },
      { op: "insert", table: "app_settings", id: "x" },
    ]),
    res.id,
  ]);
  await assert.rejects(undoAgentAction(db, res.id), /Refusing to undo insert on table app_settings/);
  assert.equal((await dayFood(db, "2026-10-24")).length, 1, "checked before anything was touched");
});

test("drinks, measurements, day notes and goals: proposals read well, limits hold", async () => {
  const ctx = await setup();
  const { db } = ctx;
  await db.run("INSERT INTO day_notes (id, local_day, body, created_at, updated_at, origin_device_id) VALUES ('n0', '2026-10-24', 'mine', ?, ?, 'dev')", [
    NOW,
    NOW,
  ]);
  const said = async (input: unknown, name: string) => {
    try {
      const { proposal } = await applyTool(ctx, name, input);
      return `${proposal.summary} | ${proposal.lines.join(" / ")}`;
    } catch (e) {
      return (e as Error).message;
    }
  };
  const out = [
    await said(
      {
        drink_type: null,
        name: "Beer",
        volume_ml: 500,
        abv_percent: 5,
        count: 1,
        calories: null,
        price: null,
        day: "2026-10-25",
        time: "20:00",
        notes: null,
      },
      "log_drink",
    ),
    await said(
      {
        kind: "blood_pressure",
        value_num: 128,
        value_num2: 82,
        value_text: null,
        unit: "mmHg",
        day: "2026-10-25",
        time: "08:00",
        notes: null,
      },
      "log_measurement",
    ),
    await said({ day: "2026-10-24", mood: 4, energy: 3, note: "Good run" }, "add_day_note"),
    await said({ day: "2026-10-25", mood: 4, energy: 3, note: "Rest day" }, "add_day_note"),
    await said(
      {
        title: "Protein",
        target_kind: "food",
        metric: "protein_g",
        comparator: ">=",
        target_num: 140,
        unit: "g",
        period: "day",
        start_day: "2026-10-26",
        end_day: null,
      },
      "create_goal",
    ),
    await said(
      {
        title: "Kcal",
        target_kind: "food",
        metric: "calories",
        comparator: "<=",
        target_num: 2200,
        unit: "kcal",
        period: "day",
        start_day: "2026-10-26",
        end_day: null,
      },
      "create_goal",
    ),
    await said(
      {
        kind: "Blood Pressure!",
        value_num: 1,
        value_num2: null,
        value_text: null,
        unit: null,
        day: "2026-10-25",
        time: null,
        notes: null,
      },
      "log_measurement",
    ),
  ];
  assert.deepEqual(out.slice(0, 2), [
    "Log 1 x Beer (19.7 g alcohol, 138 kcal) | 2026-10-25 20:00: 1 x Beer, 500 ml, 5% ABV, about 138 kcal each",
    "Log blood_pressure: 128/82 mmHg | 2026-10-25 08:00: blood_pressure 128/82 mmHg",
  ]);
  assert.match(out[2], /already has a note/);
  assert.equal(out[3], "Add the note for 2026-10-25 | 2026-10-25: mood 4, energy 3. Rest day");
  assert.equal(out[4], 'Create goal "Protein" | Protein (protein_g >= 140 g per day), from 2026-10-26');
  assert.match(out[5], /calorie target is set by the owner/);
  assert.match(out[6], /lower_snake_case/);
  const [drink] = await db.all<{ created_by: string; local_day: string }>("SELECT created_by, local_day FROM drink_entries");
  assert.deepEqual(drink, { created_by: "assistant", local_day: "2026-10-25" });
});

test("energy_needs calculates from the owner's numbers without reading the database", async () => {
  const { db } = memoryDriver(); // no tables at all: proves nothing is read
  const out = await TOOLS_BY_NAME.get("energy_needs")!.run(db, {
    sex: "male",
    age_years: 35,
    height_cm: 180,
    weight_kg: 80,
    activity: "moderate",
    kg_per_week: -0.5,
  });
  const r = out.result as Record<string, number | boolean>;
  assert.equal(r.bmr_kcal, 1755);
  assert.equal(r.tdee_kcal, 2720);
  assert.equal(r.target_kcal, 2170);
  assert.equal(r.target_floored_at_bmr, false);
  assert.equal(r.protein_target_g, 128);
  await assert.rejects(
    TOOLS_BY_NAME.get("energy_needs")!.run(db, { sex: "male", age_years: 35, height_cm: 180, weight_kg: 80, activity: "moderate", kg_per_week: -3 }),
  );
});

test("0005 keeps existing disclosures when it rebuilds the table, and then accepts photos", async () => {
  const { db } = memoryDriver();
  const all = realMigrations();
  await migrate(db, all.slice(0, 4));
  await db.run("INSERT INTO chat_conversations (id, created_at, updated_at, origin_device_id) VALUES ('c', 1, 1, 'd')");
  const insert = (id: string, cls: string) =>
    db.run(
      `INSERT INTO ai_disclosures (id, conversation_id, sent_at_ms, data_class, summary, payload_json, bytes, created_at, updated_at, origin_device_id)
       VALUES (?, 'c', 5, ?, 'old', '{}', 2, 5, 5, 'd')`,
      [id, cls],
    );
  await insert("x", "aggregate");
  await assert.rejects(insert("p", "photo"), /CHECK/);
  await migrate(db, all);
  assert.deepEqual(await db.all("SELECT id FROM ai_disclosures"), [{ id: "x" }]);
  await insert("p", "photo");
  const [idx] = await db.all<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'idx_ai_disclosures_sent'");
  assert.equal(idx.n, 1);
});

test("writes and undo work on the phone driver without nesting plugin transactions", async () => {
  const { conn, calls } = fakePlugin();
  const db = capacitorDriver(conn);
  await migrate(db, realMigrations());
  calls.length = 0;
  const ctx: ActionContext = { db, deviceId: DEV, now: NOW, timeZone: TZ };
  const res = await applyTool(ctx, "log_food", { entries: [lunch, { ...lunch, name: "Salad" }] });
  assert.equal((await dayFood(db, "2026-10-24")).length, 2);
  const r2 = await applyTool(ctx, "create_meal_prep", chili);
  assert.ok(!calls.includes("run:true") && !calls.includes("run:undefined"), "never nests plugin transactions");
  assert.equal(await undoAgentAction(db, res.id, NOW + 1), 2);
  await undoAgentAction(db, r2.id, NOW + 2);
  assert.equal((await dayFood(db, "2026-10-24")).length, 0);
  assert.equal((await listMealPreps(db)).length, 0);
});
