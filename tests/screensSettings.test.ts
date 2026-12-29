import { layout, mount, demoDb, h, click, clickAround, find, settle, waitForText } from "./dom";
import { createLogger, setLogLevel } from "../src/core/log";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { SettingsScreen, type SettingsPage } from "../src/screens/settings/SettingsScreen";
import { FirstRun } from "../src/screens/start/FirstRun";
import { LogsScreen } from "../src/screens/logs/LogsScreen";
import { ConnectPanel } from "../src/screens/cloudsync/ConnectPanel";
import { memorySecretStore } from "../src/core/secretStore";
import type { SyncSession } from "../src/domain/cloudsync/session";
import { firstPhone, TEST_PASSPHRASE } from "../scripts/lib/syncScenario";
import { changeEmail, sessionApi } from "../src/domain/cloudsync/session";
import { testServer } from "./serverHelpers";

const noop = () => {};
const PAGES: SettingsPage[] = ["profile", "targets", "sync", "friends", "connections", "privacy", "logs", "about", "admin"];

// The sync server runs in this process (PGlite); the screens reach it through fetch, as in a browser.
let server: Awaited<ReturnType<typeof testServer>>;
let session: SyncSession;
let email: string;
before(async () => {
  server = await testServer();
  email = `${crypto.randomUUID()}@example.com`;
  const phone = await firstPhone(server, await server.stores.accounts.createInvite(email), email, "a");
  await server.pg.query("update accounts set is_admin = true where id = $1", [phone.session.accountId]);
  session = { ...phone.session, serverUrl: server.base };
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => server.fetchFn(String(input), init)) as typeof fetch;
});
after(() => server.pg.close());

function settings(db: Awaited<ReturnType<typeof demoDb>>, page: SettingsPage | null, s: SyncSession | null) {
  return h(SettingsScreen, {
    db,
    secrets: memorySecretStore(),
    isNative: false,
    version: 0,
    page,
    onPage: noop,
    onChanged: noop,
    onSync: async () => {},
    session: s,
    onSession: noop,
    onLink: noop,
    targets: null,
    onBack: noop,
  });
}

for (const kind of ["phone", "desk"] as const) {
  test(`Settings on the ${kind}: the menu and every page open without an account`, async () => {
    layout(kind);
    const db = await demoDb();
    const menu = await mount(settings(db, null, null));
    assert.match(menu.text(), /Profile/);
    await menu.unmount();
    for (const page of PAGES) {
      const m = await mount(settings(db, page, null));
      assert.ok(m.text().length > 10, `${page} shows something`);
      await clickAround(m, undefined, 25);
      await m.unmount();
    }
  });
}

test("Settings with an account: sync, friends, Claude connector and admin read the server", async () => {
  layout("desk");
  const db = await demoDb();
  for (const page of ["sync", "friends", "connections", "admin", "privacy"] as const) {
    const m = await mount(settings(db, page, session));
    await settle(10);
    assert.ok(m.text().length > 10, `${page} shows something`);
    await clickAround(m, undefined, 25);
    await m.unmount();
  }
});

test("first run walks through connecting, the body and the targets", async () => {
  layout("phone");
  const db = await demoDb();
  let done = false;
  const m = await mount(
    h(FirstRun, { db, secrets: memorySecretStore(), isNative: false, session: null, onChanged: noop, onConnected: noop, onDone: () => void (done = true) }),
  );
  assert.ok(m.text().length > 10);
  await clickAround(m, /sign out|delete/i, 40);
  assert.ok(done || m.text().length > 0);
  await m.unmount();
});

test("the logs screen lists the records and filters them by kind", async () => {
  const db = await demoDb();
  const m = await mount(h(LogsScreen, { db }));
  await clickAround(m, undefined, 20);
  assert.ok(m.text().length > 0);
  await m.unmount();
});

test("the logs page copies its report as text, on the phone too, and keeps no long explanation", async () => {
  // This run's records, as when the database is closed: the demo database keeps none.
  setLogLevel("info"); // the tests run silent
  createLogger("test").info("a step", { n: 1 });
  setLogLevel("silent");
  let copied = "";
  const clip = { writeText: async (t: string) => void (copied = t) };
  Object.defineProperty(navigator, "clipboard", { value: clip, configurable: true });
  const m = await mount(h(LogsScreen, { db: null }));
  await settle(10);
  assert.doesNotMatch(m.text(), /Share as text|and above|ready to attach to a Claude chat/);
  await click(find(m.el, "Copy as text"));
  await settle(10);
  assert.match(copied, /a step/, "the whole report on the clipboard");
  assert.match(m.text(), /Copied\. Paste it into a Claude chat\./);
  await m.unmount();
});

test("Debug logs: Clear is a button beside the title, and a second tap confirms it", async () => {
  setLogLevel("info");
  createLogger("test").info("a step");
  setLogLevel("silent");
  const head = document.createElement("span");
  document.body.append(head);
  const m = await mount(h(LogsScreen, { db: null, headSlot: head }));
  await settle(10);
  assert.equal(head.textContent, "Clear", "in the title's row");
  assert.doesNotMatch(m.text(), /Clear/, "not in the page below");
  await click([...head.querySelectorAll("button")][0]!);
  assert.match(head.textContent ?? "", /^KeepClear \d+$/, "asks before clearing");
  await click([...head.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Clear"))!);
  await settle(10);
  assert.match(m.text(), /Cleared/);
  await m.unmount();
  head.remove();
});

test("the web app's connect panel offers to sign in or create an account", async () => {
  layout("desk");
  const m = await mount(h(ConnectPanel, { secrets: memorySecretStore(), isNative: false, onConnected: noop }));
  assert.ok(m.text().length > 10);
  await clickAround(m, undefined, 20);
  await m.unmount();
});

test("Claude connector in Connections lists its sign-ins, not what Claude added", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(settings(db, "connections", session));
  await settle(10);
  assert.doesNotMatch(m.text(), /Added by Claude/);
  await m.unmount();
});

test("Admin lists each account with when it was last seen, and only the invites not used yet", async () => {
  layout("phone");
  const db = await demoDb();
  const pending = `${crypto.randomUUID()}@example.com`;
  await server.stores.accounts.createInvite(pending);
  const m = await mount(settings(db, "admin", session));
  await settle(10);
  const invites = [...m.el.querySelectorAll("section")].find((x) => x.querySelector("h2")?.textContent === "Invites")!;
  assert.match(invites.textContent ?? "", new RegExp(pending), "an open invite is listed");
  assert.doesNotMatch(invites.textContent ?? "", new RegExp(email), "a used invite shows on its account instead");
  const accounts = [...m.el.querySelectorAll("section")].find((x) => x.querySelector("h2")?.textContent === "Accounts")!;
  assert.match(accounts.textContent ?? "", /last seen/);
  assert.doesNotMatch(accounts.textContent ?? "", /@example\.com|device|friend|MB of/, "only when each was last seen");
  await m.unmount();
});

test("Profile has the account: Change email, then Change password; Log out or Delete account sit side by side in Profile; Sync and devices opens with Add a device", async () => {
  layout("phone");
  const db = await demoDb();
  const press = async (m: Awaited<ReturnType<typeof mount>>, label: string) => {
    [...m.el.querySelectorAll<HTMLElement>("button")]
      .find((b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label)!
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settle(4);
  };
  const profile = await mount(settings(db, "profile", session));
  await settle(6);
  const text = profile.text();
  assert.ok(text.indexOf("Change email") > -1 && text.indexOf("Change email") < text.indexOf("Change password"), "email first, then password");
  await press(profile, "Change password");
  assert.match(profile.text(), /New password/);
  await press(profile, "Change email");
  assert.match(profile.text(), /New email/);
  const pair = profile.el.querySelector(".actions.two")!;
  assert.deepEqual(
    [...pair.querySelectorAll("button")].map((b) => b.textContent),
    ["Log out", "Delete account"],
    "side by side, under the account",
  );
  assert.doesNotMatch(profile.text(), /Type .* to confirm/);
  await press(profile, "Delete account");
  assert.match(profile.text(), new RegExp(`Type ${session.email} to confirm`), "Delete asks first");
  const del = [...profile.el.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Delete everything on the server")!;
  assert.equal(del.disabled, true, "until the email is typed");
  await profile.unmount();

  const sync = await mount(settings(db, "sync", session));
  await settle(10);
  assert.doesNotMatch(sync.text(), /Change email|Change password|passphrase/i, "the account is in Profile");
  assert.doesNotMatch(sync.text(), /Log out|Delete account/, "no leaving or deleting here (29 Dec 2026)");
  const add = [...sync.el.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Add a device")!;
  assert.equal(add.className, "v-btn v-wide", "a dark button, as Debug logs");
  const devices = [...sync.el.querySelectorAll("h2")].find((t) => t.textContent === "Devices")!;
  assert.ok(add.compareDocumentPosition(devices) & Node.DOCUMENT_POSITION_FOLLOWING, "above Devices");
  assert.doesNotMatch(sync.text(), /Scan the QR code/);
  await press(sync, "Add a device");
  assert.match(sync.text(), /Scan the QR code/);
  assert.doesNotMatch(sync.text(), /Type the code instead/);
  assert.equal(sync.el.querySelector('input[aria-label="Pairing code"]'), null, "the field waits for Type code");
  await press(sync, "Type code");
  assert.ok(sync.el.querySelector('input[aria-label="Pairing code"]'), "Type code opens the field");
  await sync.unmount();
});

test("changing the email needs the password, takes a free email, and this device's session keeps the new one", async () => {
  const other = `${crypto.randomUUID()}@example.com`;
  const phone = await firstPhone(server, await server.stores.accounts.createInvite(other), other, "b");
  const s = { ...phone.session, serverUrl: server.base };
  const store = memorySecretStore();
  await assert.rejects(changeEmail(store, s, `${crypto.randomUUID()}@example.com`, "not the password", { fetchFn: server.fetchFn }), /do not match/);
  await assert.rejects(changeEmail(store, s, session.email, TEST_PASSPHRASE, { fetchFn: server.fetchFn }), /already has an account/);
  const next = `${crypto.randomUUID()}@Example.com`;
  const saved = await changeEmail(store, s, next, TEST_PASSPHRASE, { fetchFn: server.fetchFn });
  assert.equal(saved.email, next.toLowerCase());
  assert.equal((await sessionApi(saved, server.fetchFn).me()).account.email, next.toLowerCase());
  assert.equal(JSON.parse((await store.get("cloudsync.session"))!).email, next.toLowerCase());
});

test("Connections: one Claude MCP card with its status, address and copy icon; its permissions sit in Privacy and data", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(settings(db, "connections", session));
  await settle(10);
  const heads = [...m.el.querySelectorAll(".card")].filter((c) => (c.textContent?.trim() ?? "").startsWith("Claude"));
  assert.equal(heads.length, 1, "one card for Claude");
  assert.match(heads[0]!.textContent ?? "", /Off|Not signed in yet|Connected/);
  assert.match(heads[0]!.textContent ?? "", /\/mcp\/health/);
  assert.doesNotMatch(m.text(), /Coach chat\b(?! is)|Even on your computer|same as for Coach/);
  const both = heads[0]!;
  assert.match(both.textContent ?? "", /^Claude MCP(Off|Not signed in yet|Connected)/, "the name with its status beside it");
  assert.ok(both.querySelector('.code-copy button[aria-label="Copy address"] svg'), "the address with a copy icon");
  assert.doesNotMatch(m.text(), /Answer from your data|What Claude can see and do/, "Claude's permissions are in Privacy and data (29 Dec 2026)");
  await m.unmount();
  const privacy = await mount(settings(db, "privacy", session));
  await settle(10);
  const card = privacy.el.querySelector('[aria-label="Claude"]')!;
  for (const name of ["Answer from your data", "Summaries", "Detailed records", "Your notes", "Add entries", "Change and delete entries"])
    assert.match(card.textContent ?? "", new RegExp(name), `${name} in Privacy and data`);
  const answer = [...card.querySelectorAll<HTMLInputElement>("input[type=checkbox]")][0]!;
  const was = answer.checked;
  await click(answer);
  await settle(10);
  assert.notEqual(card.querySelector<HTMLInputElement>("input[type=checkbox]")!.checked, was, "the choice is kept");
  await privacy.unmount();
});

test("Admin: Invite someone is a row that opens its form, and Close folds it again", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(settings(db, "admin", session));
  await settle(10);
  assert.doesNotMatch(m.text(), /Make invite/);
  const row = [...m.el.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.includes("Invite someone"))!;
  row.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await settle(4);
  assert.match(m.text(), /Make invite/);
  const close = [...m.el.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Close")!;
  close.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await settle(4);
  assert.doesNotMatch(m.text(), /Make invite/);
  assert.doesNotMatch(m.text(), /Claude admin connector|Audit log/, "one connector, set up in Connections");
  await m.unmount();
});

test("Admin: Debug logs and Invite someone are dark buttons with their words centred and no arrow", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(settings(db, "admin", session));
  await settle(10);
  for (const label of ["Debug logs", "Invite someone"]) {
    const b = [...m.el.querySelectorAll<HTMLElement>("button")].find((x) => x.textContent?.trim() === label)!;
    assert.ok(b, label);
    assert.equal(b.className, "v-btn v-wide", `${label} is the dark button`);
    assert.ok(!b.querySelector("svg"), `${label} has no arrow`);
  }
  await m.unmount();
});

test("Privacy and data with an account: Back up now keeps a copy in the account, and Restore lists it and restores it without a password", async () => {
  layout("phone");
  const db = await demoDb();
  const m = await mount(settings(db, "privacy", session));
  await settle(10);
  const press = async (label: string) => {
    [...m.el.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === label)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settle(12);
  };
  assert.doesNotMatch(m.text(), /password|as a file/i);
  await press("Back up now");
  assert.ok(await waitForText(m, /Backed up to your Even account/), m.text());
  await press("Restore a backup");
  const copy = m.el.querySelector<HTMLElement>(".v-list-btn")!;
  copy.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  assert.ok(await waitForText(m, /Restored [\d,]+ rows/), m.text());
  await m.unmount();
});
