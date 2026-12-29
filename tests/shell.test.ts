import { layout, mount, demoDb, h, clickAround, find, click, settle } from "./dom";
import test, { mock } from "node:test";
import assert from "node:assert/strict";

// The shell opens the platform's database; here it gets the demo month instead (as the captures do).
const db = await demoDb();
mock.module("../src/platform/openDatabase.ts", { namedExports: { DB_NAME: "health", openDatabase: async () => ({ db, applied: [] }) } });
const { App } = await import("../src/shell/App");
const { SideNavFrame } = await import("../src/apps/web/SideNav");
const { TabBarFrame } = await import("../src/apps/android/TabBar");

for (const [name, Frame, kind] of [
  ["web app's side menu", SideNavFrame, "desk"],
  ["phone's tab bar", TabBarFrame, "phone"],
] as const) {
  test(`the app opens on Today and the ${name} reaches every section`, async () => {
    layout(kind);
    const m = await mount(h(App, { target: { Frame } }), { frame: false });
    await settle(10);
    assert.match(m.text(), /Hi, Alex/);
    for (const tab of ["Food", "Meal prep", "Today"]) {
      await click(find(m.el, tab));
      await settle(6);
    }
    await clickAround(m, /sign out|log out|disconnect|delete|remove|erase|reset/i, 40);
    await m.unmount();
  });
}

test("a target's gate stands in front of the app until it lets it through", async () => {
  layout("desk");
  const m = await mount(h(App, { target: { Frame: SideNavFrame, gate: () => h("p", null, "Connect first") } }), { frame: false });
  await settle(10);
  assert.match(m.text(), /Connect first/);
  await m.unmount();
});

test("Today's header reads notifications, then sync, then settings", async () => {
  layout("phone");
  const m = await mount(h(App, { target: { Frame: TabBarFrame } }), { frame: false });
  await settle(10);
  const order = [...m.el.querySelectorAll("button")]
    .map((b) => b.getAttribute("aria-label") ?? "")
    .map((l) => (l.startsWith("Notifications") ? "notifications" : /Garmin/.test(l) ? "sync" : l === "Settings" ? "settings" : null))
    .filter(Boolean);
  assert.deepEqual(order.slice(0, 3), ["notifications", "sync", "settings"]);
  await m.unmount();
});
