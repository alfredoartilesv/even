import { layout, mount, demoDb, h, click } from "./dom";
import test from "node:test";
import assert from "node:assert/strict";
import { SettingsScreen, type SettingsPage } from "../src/screens/settings/SettingsScreen";
import { memorySecretStore } from "../src/core/secretStore";
import { deviceId } from "../src/db/settings";
import { listDisclosures, recordDisclosure } from "../src/domain/claude/store";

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

test("About has no Where your data goes card; Privacy lists no sends to Claude, though they are recorded, and keeps backups in the account, with no password or file", async () => {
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
  assert.doesNotMatch(privacy.text(), /What Claude can see/, "the consents are in Connections, with what Claude may do");
  assert.doesNotMatch(privacy.text(), /Sent to Claude|Newest send|Older send/, "the list of sends is gone");
  assert.equal((await listDisclosures(db)).length, 2, "every send is still recorded");
  assert.doesNotMatch(privacy.text(), /password|as a file|backup file/i, "no backup password and no file");
  assert.match(privacy.text(), /Backups are kept in your Even account\. Connect one/, "without an account there is nothing to back up to");
  await privacy.unmount();
});

test("Privacy says how much is stored on one line, and the backup card has no explanation", async () => {
  const db = await demoDb();
  const privacy = await mount(settings(db, "privacy"));
  assert.match(privacy.text(), /In this browser\d+(\.\d)? (KB|MB)/);
  assert.doesNotMatch(privacy.text(), /Health readings|encrypted database|An encrypted copy of everything/);
  await privacy.unmount();
});

test("a Claude sign-in's Disconnect is the same button as Garmin's", async () => {
  const { GrantList } = await import("../src/screens/cloudsync/ConnectorSettings");
  const { DisconnectButton } = await import("../src/ui/controls");
  let cut = "";
  const grant = { id: "g1", clientName: "Claude", createdAt: 1, lastUsedAt: 2 } as never;
  const m = await mount(h(GrantList, { grants: [grant], onDisconnect: (g: { clientName: string }) => void (cut = g.clientName) }));
  const garmin = await mount(h(DisconnectButton, { onClick: () => {} }));
  const button = m.el.querySelector(".actions button")!;
  assert.equal(button.className, garmin.el.querySelector(".actions button")!.className);
  assert.equal(button.textContent, "Disconnect");
  assert.doesNotMatch(m.text(), /connected|last used/, "the name and its Disconnect, no dates");
  await click(button);
  assert.equal(cut, "Claude");
  await m.unmount();
  await garmin.unmount();
});
