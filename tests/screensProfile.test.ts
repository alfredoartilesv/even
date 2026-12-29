import { layout, mount, demoDb, h, click, find } from "./dom";
import test from "node:test";
import assert from "node:assert/strict";
import { ProfileSettings } from "../src/screens/settings/ProfileSettings";
import { loadProfile, saveProfile } from "../src/domain/settings/profile";
import { localDay } from "../src/core/tz";

const noop = () => {};
const profile = (db: Awaited<ReturnType<typeof demoDb>>) => h(ProfileSettings, { db, onChanged: noop, connected: true, onOpenSync: noop });

test("Profile: each part is a card, the texts say where the data is kept, and nothing speaks of a chat", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(profile(db));
  const titles = [...m.el.querySelectorAll("section.card h2")].map((x) => x.textContent);
  assert.deepEqual(titles, ["About you", "Height and weight", "Account", "Your estimates"]);
  assert.doesNotMatch(m.text(), /chat/i);
  assert.match(m.text(), /in your Even account/);
  assert.match(m.text(), /Settings > Targets/);
  assert.ok(!m.el.querySelector("fieldset"), "sex is a labelled group of chips, without a frame");
  for (const head of m.el.querySelectorAll(".body-head")) assert.ok(head.querySelector(".segmented"), "each unit choice sits beside its name");
  await m.unmount();
});

test("Profile: the weight goal and weights read in pounds for an owner who weighs in pounds, and Save weigh-in shows once the weight moves", async () => {
  layout("phone");
  const db = await demoDb();
  const day = localDay(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  await saveProfile(db, { ...(await loadProfile(db)), weightUnit: "lb" }, day);
  const m = await mount(profile(db));
  assert.match(m.text(), /Lose 1\.1 lb a week/);
  assert.doesNotMatch(m.text(), /kg a week/);
  assert.ok(!/Save weigh-in/.test(m.text()), "nothing to save at the last weigh-in");
  await click(find(m.el, "More: Weight"));
  assert.match(m.text(), /Save weigh-in/);
  await m.unmount();
});
