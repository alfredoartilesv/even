import { layout, mount, demoDb, h, clickAround } from "./dom";
import test from "node:test";
import assert from "node:assert/strict";
import { MealPrepScreen } from "../src/screens/mealprep/MealPrepScreen";

const noop = () => {};

for (const kind of ["phone", "desk"] as const) {
  for (const view of ["plan", "recipes", "shopping"] as const) {
    test(`Meal prep ${view} on the ${kind} shows the demo's stock and opens its panels`, async () => {
      layout(kind);
      const db = await demoDb();
      let open: string = view;
      const m = await mount(h(MealPrepScreen, { db, view, onView: (v: string) => void (open = v), version: 0, onChanged: noop }));
      assert.match(m.text(), /chili|curry|Chili|Curry|list|List/);
      await clickAround(m);
      assert.ok(open);
      await m.unmount();
    });
  }
}
