import { layout, mount, demoDb, h, click, find } from "./dom";
import test from "node:test";
import assert from "node:assert/strict";
import { SettingsScreen, type SettingsPage } from "../src/screens/settings/SettingsScreen";
import { memorySecretStore } from "../src/core/secretStore";
import { deviceId } from "../src/db/settings";
import { recordDisclosure } from "../src/domain/claude/store";

const noop = () => {};
const settings = (db: Awaited<ReturnType<typeof demoDb>>, page: SettingsPage) =>
  h(SettingsScreen, {
    db,
    secrets: memorySecretStore(),
    isNative: false,
    version: 0,
    page,
    onPage: noop,
    onChanged: noop,
    onSync: async () => {},
    session: null,
    onSession: noop,
    onLink: noop,
    targets: null,
  });

test("About has no Where your data goes card; Privacy shows the latest send to Claude and the backup password on a row of its own", async () => {
  layout("phone");
  const db = await demoDb();
  const dev = await deviceId(db);
  for (const [i, summary] of ["Older send", "Connector: Newest send, 2026-12-28 to 2026-12-28 (5)"].entries())
    await recordDisclosure(db, dev, {
      conversationId: null,
      messageId: null,
      at: 1_000 + i,
      toolName: "list_food_entries",
      dataClass: "raw",
      summary,
      payload: "{}",
    });
  const about = await mount(settings(db, "about"));
  assert.doesNotMatch(about.text(), /Where your data goes/);
  await about.unmount();
  const privacy = await mount(settings(db, "privacy"));
  assert.match(privacy.text(), /Newest send, Mon,? 28 Dec \(5\)|Newest send, Mon,? Dec 28 \(5\)/, "one day, as a date");
  assert.doesNotMatch(privacy.text(), /2026-12-28/);
  assert.doesNotMatch(privacy.text(), /Older send/, "only the latest is listed");
  const pw = privacy.el.querySelector(".backup-pw")!;
  assert.match(pw.textContent ?? "", /Backup password.*Not set yet/);
  await click(find(pw, "Set password"));
  assert.match(privacy.text(), /Repeat password/, "the password form opens");
  await click(find(privacy.el, "Show all 2"));
  assert.match(privacy.text(), /Older send/);
  await privacy.unmount();
});
