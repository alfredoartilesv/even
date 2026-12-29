import { layout, mount, demoDb, h, click, find, type } from "./dom";
import test from "node:test";
import assert from "node:assert/strict";
import { ProfileSettings } from "../src/screens/settings/ProfileSettings";
import { memorySecretStore } from "../src/core/secretStore";
import { loadProfile, saveProfile } from "../src/domain/settings/profile";
import { localDay } from "../src/core/tz";

const noop = () => {};
const profile = (db: Awaited<ReturnType<typeof demoDb>>) =>
  h(ProfileSettings, { db, onChanged: noop, secrets: memorySecretStore(), session: null, onSession: noop });
const day = () => localDay(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);

test("Profile reads like Targets: titled groups of rows, no cards or Save button, and nothing speaks of a chat", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(profile(db));
  const groups = [...m.el.querySelectorAll(".v-targets-head")].map((x) => x.textContent?.trim());
  assert.deepEqual(groups, ["About you", "Height and weight", "Your estimates"], "nothing after the estimates");
  assert.ok(!m.el.querySelector(".card, fieldset, button[type=submit]"), "rows only, saved as they change");
  assert.doesNotMatch(m.text(), /chat/i);
  const rows = [...m.el.querySelectorAll(".v-list li")];
  assert.ok(rows.at(-1)?.textContent?.startsWith("Suggested protein"), "Suggested protein is the last row");
  assert.match(m.text(), /Suggested calories[\d,]+ kcal/, "a suggestion, not a target");
  assert.doesNotMatch(m.text(), /what your body burns|with your activity level/, "figures only, no notes");
  assert.doesNotMatch(m.text(), /Calorie target|\bAge\b/);
  assert.doesNotMatch(m.text(), /Mifflin|Sync & devices|Every field is optional/);
  await m.unmount();
});

test("Profile saves each choice as it is made", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(profile(db));
  await click(find(m.el, "Female"));
  assert.equal((await loadProfile(db)).sex, "female");
  await type(m.el.querySelector("#profile-goal")!, "0");
  assert.equal((await loadProfile(db)).kgPerWeek, 0);
  const name = m.el.querySelector<HTMLInputElement>("#profile-name")!;
  await type(name, "Sam");
  name.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  await click(find(m.el, "Male"));
  assert.equal((await loadProfile(db)).name, "Sam");
  await m.unmount();
});

test("Profile: the weight goal and weights read in pounds for an owner who weighs in pounds, and Save weigh-in shows once the weight moves", async () => {
  layout("phone");
  const db = await demoDb();
  await saveProfile(db, { ...(await loadProfile(db)), weightUnit: "lb" }, day());
  const m = await mount(profile(db));
  assert.match(m.text(), /Lose 1\.1 lb a week/);
  assert.doesNotMatch(m.text(), /kg a week/);
  assert.ok(!/Save weigh-in/.test(m.text()), "nothing to save at the last weigh-in");
  await click(find(m.el, "Weight, more"));
  assert.match(m.text(), /Save weigh-in/);
  await click(find(m.el, "Save weigh-in"));
  assert.match(m.text(), /Weigh-in saved/);
  await click(find(m.el, "kg"));
  assert.equal((await loadProfile(db)).weightUnit, "kg");
  await m.unmount();
});

test("Profile's estimates show a dash, and no note, when a figure cannot be made", async () => {
  layout("phone");
  const db = await demoDb();
  await saveProfile(db, { ...(await loadProfile(db)), birthDate: null, sex: null }, day());
  const m = await mount(profile(db));
  assert.match(m.text(), /Basal \(BMR\)–/);
  assert.doesNotMatch(m.text(), /Add your/);
  await m.unmount();
});
