import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TabBar } from "../src/apps/android/TabBar";
import { SideNav, type SideNavState } from "../src/apps/web/SideNav";
import { TABS, visibleTabs } from "../src/shell/tabs";
import { connectGate } from "../src/apps/web/connectGate";
import type { SyncSession } from "../src/domain/cloudsync/session";
import { greeting } from "../src/domain/dashboard/greeting";
import { MEAL_PREP_VIEWS } from "../src/screens/mealprep/MealPrepScreen";
import { FOOD_VIEWS } from "../src/screens/food/FoodScreen";
import { ConnectorSettings } from "../src/screens/cloudsync/ConnectorSettings";
import { ADMIN_MENU, SETTINGS_MENU, youLinkShown } from "../src/screens/settings/SettingsScreen";
import { Ring } from "../src/ui/charts";
import { ChipGroup, RangePicker, ScaleRating, Switch } from "../src/ui/controls";
import { Icon, ICON_NAMES } from "../src/ui/icons";
import { MenuList, NavMenu, PageHeader, QuickActions, SectionHeader, Segmented, SubTabs } from "../src/ui/layout";
import { drinkKind } from "../src/screens/alcohol/AlcoholView";

const noop = () => {};

test("PageHeader: one h1, optional subtitle, optional back button named for where it goes, leading and actions around the title", () => {
  const plain = renderToStaticMarkup(h(PageHeader, { title: "Alcohol" }));
  assert.equal((plain.match(/<h1/g) ?? []).length, 1);
  assert.match(plain, /<h1>Alcohol<\/h1>/);
  assert.doesNotMatch(plain, /<button/);
  assert.match(
    renderToStaticMarkup(h(PageHeader, { title: "Hi", subtitle: "Monday 26 October" })),
    /<h1>Hi<\/h1><div class="muted small">Monday 26 October<\/div>/,
  );

  const back = renderToStaticMarkup(h(PageHeader, { title: "Profile", onBack: noop, backLabel: "Dashboard" }));
  assert.match(back, /class="back-button" aria-label="Back to Dashboard"><svg[^]*?<span>Dashboard<\/span><\/button>/);

  const full = renderToStaticMarkup(h(PageHeader, { title: "Dashboard", leading: h("img", { alt: "me" }), actions: h("button", null, "Sync") }));
  assert.ok(full.indexOf("<img") < full.indexOf("<h1") && full.indexOf("<h1") < full.indexOf("Sync"), "leading, title, actions in that order");
});

test("SubTabs: a labelled nav, the open view marked aria-current", () => {
  const html = renderToStaticMarkup(
    h(SubTabs<"a" | "b">, {
      items: [
        { id: "a", label: "Stock" },
        { id: "b", label: "Recipes" },
      ],
      value: "b",
      onChange: noop,
      label: "Views",
    }),
  );
  assert.match(html, /^<nav class="tabs sub" aria-label="Views">/);
  assert.match(html, /<button type="button" class="">Stock<\/button>/);
  assert.match(html, /class="active" aria-current="page">Recipes/);
  assert.equal((html.match(/aria-current/g) ?? []).length, 1);
});

test("Segmented and ChipGroup: radio groups with exactly one checked option", () => {
  const seg = renderToStaticMarkup(
    h(Segmented<"day" | "week">, {
      items: [
        { id: "day", label: "Day" },
        { id: "week", label: "Week" },
      ],
      value: "week",
      onChange: noop,
      label: "Period",
    }),
  );
  assert.match(seg, /role="radiogroup" aria-label="Period"/);
  assert.equal((seg.match(/aria-checked="true"/g) ?? []).length, 1);
  assert.match(seg, /aria-checked="true" class="active">Week/);

  const chips = renderToStaticMarkup(
    h(ChipGroup<string>, {
      options: [
        { id: "today", label: "Today" },
        { id: "week", label: "7 days" },
      ],
      value: "today",
      onChange: noop,
      label: "Period",
    }),
  );
  assert.match(chips, /class="chip active">Today/);
  assert.match(chips, /aria-checked="false" class="chip">7 days/);

  // RangePicker is a ChipGroup keyed by days.
  const range = renderToStaticMarkup(h(RangePicker, { value: 30, onChange: noop }));
  assert.match(range, /aria-checked="true" class="chip active">30 days/);
});

test("icons: every one is a hidden 24 px line drawing in the current color", () => {
  assert.ok(ICON_NAMES.length >= 8);
  for (const name of ICON_NAMES) {
    const svg = renderToStaticMarkup(h(Icon, { name }));
    assert.match(svg, /^<svg class="icon" width="24" height="24" viewBox="0 0 24 24"/, name);
    assert.match(svg, /stroke="currentColor"/, name);
    assert.match(svg, /aria-hidden="true"/, name);
    assert.match(svg, /<(path|rect|circle)/, name);
  }
  assert.match(renderToStaticMarkup(h(Icon, { name: "camera", size: 22 })), /width="22" height="22"/);
});

const navState = (over: Partial<SideNavState>): SideNavState => ({ docked: false, open: false, rail: false, setOpen: noop, toggleRail: noop, ...over });

test("Android tab bar: Today, Food, Add, Activity and Coach by default, each with an icon in its area and a short label, the open one aria-current", () => {
  assert.deepEqual(
    TABS.map((t) => t.label),
    ["Today", "Food and drinks", "Meal prep", "Activity", "Journal", "Coach", "You"],
  );
  const html = renderToStaticMarkup(h(TabBar, { tab: "food", onTab: noop, onAdd: noop }));
  assert.equal((html.match(/<button/g) ?? []).length, 5);
  assert.equal((html.match(/<svg/g) ?? []).length, 5);
  assert.match(html, /data-area="food" class="active" aria-current="page"><svg[^]*?<span>Food<\/span>/);
  assert.match(html, /<span>Food<\/span><\/button><button type="button" class="tabbar-add" aria-label="Add" aria-haspopup="dialog">/, "Add sits in the middle");
  assert.match(html, /tabbar-add[^]*<span>Activity<\/span>[^]*<span>Coach<\/span>/, "Activity, then Coach, after Add");
  assert.doesNotMatch(html, />Prep<|>Journal<|>You</);
});

test("Android tab bar with Meal prep chosen for the fourth button: Today, Food, Add, Prep and Coach, Activity left to You", () => {
  const prep = visibleTabs(true, "prep");
  assert.deepEqual(
    prep.filter((t) => t.phone).map((t) => t.id),
    ["today", "food", "prep", "coach"],
  );
  const html = renderToStaticMarkup(h(TabBar, { tab: "today", onTab: noop, tabs: prep, onAdd: noop }));
  assert.match(html, /tabbar-add[^]*<span>Prep<\/span>[^]*<span>Coach<\/span>/);
  assert.doesNotMatch(html, />Activity<|>Journal<|>You</);
});

test("web side menu: every section but You in the list, each with a tile in its area, You at the foot, the open one aria-current", () => {
  const html = renderToStaticMarkup(h(SideNav, { tab: "food", onTab: noop, nav: navState({ open: true }), account: null }));
  assert.equal((html.match(/class="sidenav-item/g) ?? []).length, 7);
  assert.equal((html.match(/class="sidenav-tile"/g) ?? []).length, 7);
  assert.match(
    html,
    /data-area="food" class="sidenav-item active" aria-current="page"><span class="sidenav-tile"[^]*?<span class="sidenav-label">Food and drinks<\/span>/,
  );
  assert.match(html, /class="sidenav-item sidenav-you"[^]*Targets, privacy, backup/);
  assert.match(html, /aria-label="Close menu"/);
  assert.match(html, /class="nav-scrim"/);
});

test("web side menu signed in: You shows the name with the account's email under it, with Sign out under it and no second email row", () => {
  const account = { email: "alex@example.com", name: "Alex Rivera", signOut: async () => {} };
  const html = renderToStaticMarkup(h(SideNav, { tab: "today", onTab: noop, nav: navState({ docked: true }), account }));
  assert.match(
    html,
    /class="sidenav-item sidenav-you"[^]*?<span class="sidenav-you-name">Alex Rivera<\/span><span class="sidenav-sub sidenav-you-email">alex@example.com<\/span>/,
  );
  assert.doesNotMatch(html, /Targets, privacy, backup/);
  assert.equal((html.match(/alex@example.com/g) ?? []).length, 1);
  assert.match(html, /Sign out/);
});

test("web side menu: a closed drawer is inert and has no scrim; docked it never is, and as icons it offers to expand", () => {
  const closed = renderToStaticMarkup(h(SideNav, { tab: "coach", onTab: noop, nav: navState({}), account: null }));
  assert.match(closed, /<nav[^>]*inert=""/);
  assert.doesNotMatch(closed, /nav-scrim/);
  const docked = renderToStaticMarkup(h(SideNav, { tab: "coach", onTab: noop, nav: navState({ docked: true }), account: null }));
  assert.doesNotMatch(docked, /inert/);
  assert.match(docked, /aria-label="Collapse menu" aria-expanded="true"/);
  const rail = renderToStaticMarkup(h(SideNav, { tab: "coach", onTab: noop, nav: navState({ docked: true, rail: true }), account: null }));
  assert.match(rail, /class="sidenav rail"/);
  assert.match(rail, /aria-label="Expand menu" aria-expanded="false"/);
  // Icons only: the label stays in the button for screen readers, the title shows it on hover.
  assert.match(rail, /title="Meal prep"[^>]*>[^]*?<span class="sidenav-label">Meal prep<\/span>/);
});

test("web side menu: a connected account is named on You, with Sign out at the foot, named on hover when the menu is icons only; none without one", () => {
  const account = { email: "alex@example.com", signOut: async () => {} };
  const html = renderToStaticMarkup(h(SideNav, { tab: "coach", onTab: noop, nav: navState({ docked: true }), account }));
  assert.match(html, /alex@example\.com[^]*class="sidenav-foot"[^]*<span class="sidenav-label">Sign out<\/span>/);
  const rail = renderToStaticMarkup(h(SideNav, { tab: "coach", onTab: noop, nav: navState({ docked: true, rail: true }), account }));
  assert.match(rail, /title="alex@example\.com"/);
  assert.match(rail, /title="Sign out"/);
  assert.doesNotMatch(renderToStaticMarkup(h(SideNav, { tab: "coach", onTab: noop, nav: navState({}), account: null })), /sidenav-foot/);
});

test("PageHeader: a frame's menu button opens the side menu at the top of a tab, not on a page with a way back; without one there is none", () => {
  const menu = (props: Parameters<typeof PageHeader>[0], open = false) =>
    renderToStaticMarkup(h(NavMenu, { value: { open, onOpen: noop } }, h(PageHeader, props)));
  assert.match(
    menu({ title: "Chat" }),
    /^<header class="topbar"><button type="button" class="menu-button" aria-label="Menu" aria-controls="sidenav" aria-expanded="false">/,
  );
  assert.match(menu({ title: "Chat" }, true), /aria-expanded="true"/);
  assert.doesNotMatch(menu({ title: "Profile", onBack: noop }), /menu-button/);
  assert.doesNotMatch(renderToStaticMarkup(h(PageHeader, { title: "Chat" })), /menu-button/);
});

test("food and drinks: the log and drinks; meal prep: plan, stock, shopping, recipes", () => {
  assert.deepEqual(
    FOOD_VIEWS.map((v) => v.id),
    ["log", "drinks"],
  );
  assert.deepEqual(
    MEAL_PREP_VIEWS.map((v) => v.id),
    ["plan", "stock", "shopping", "recipes"],
  );
});

test("You menu: every page once, Activity, Meal prep and Journal as links, each with an icon and a description, Debug logs only under Admin", () => {
  const items = SETTINGS_MENU.flatMap((g) => g.items);
  assert.deepEqual(items.map((i) => i.id).sort(), ["about", "activity", "connections", "friends", "journal", "prep", "privacy", "profile", "sync", "targets"]);
  assert.deepEqual(
    ADMIN_MENU.items.map((i) => i.id),
    ["admin", "logs"],
  );
  for (const i of [...items, ...ADMIN_MENU.items]) assert.ok(i.description && ICON_NAMES.includes(i.icon), i.id);
  const html = renderToStaticMarkup(h(MenuList<string>, { groups: SETTINGS_MENU, onOpen: noop }));
  assert.equal((html.match(/class="menu-row"/g) ?? []).length, 10);
  assert.match(html, /<h2 class="menu-title">Your health<\/h2>/);
  assert.doesNotMatch(html, /Debug logs/);
  const admin = renderToStaticMarkup(h(MenuList<string>, { groups: [...SETTINGS_MENU, ADMIN_MENU], onOpen: noop }));
  assert.match(admin, /<span class="menu-label">Debug logs<\/span><span class="menu-desc muted small">/);
});

test("You on the phone links to the sections the tab bar leaves out, Meal prep or Activity, and Journal; the web's side menu lists them all, so none", () => {
  const links = (navListsAll: boolean, slot: "activity" | "prep") =>
    SETTINGS_MENU.flatMap((g) => g.items)
      .map((i) => i.id)
      .filter((id) => youLinkShown(id, navListsAll, slot) && (id === "activity" || id === "journal" || id === "prep"));
  assert.deepEqual(links(false, "activity"), ["prep", "journal"]);
  assert.deepEqual(links(false, "prep"), ["activity", "journal"]);
  assert.deepEqual(links(true, "activity"), []);
  assert.ok(youLinkShown("profile", true, "activity") && youLinkShown("about", false, "prep"), "pages of You always show");
});

test("SectionHeader and QuickActions: headings with an optional link, actions as labelled icon buttons", () => {
  assert.equal(renderToStaticMarkup(h(SectionHeader, { title: "Energy" })), '<div class="section-head"><h2>Energy</h2></div>');
  assert.match(
    renderToStaticMarkup(h(SectionHeader, { title: "Workouts", action: "Your activity", onAction: noop })),
    /<button type="button" class="link accent small">Your activity ›<\/button>/,
  );
  const qa = renderToStaticMarkup(
    h(QuickActions, {
      actions: [
        { id: "a", label: "Log food", icon: "food", onClick: noop },
        { id: "b", label: "Ask Claude", icon: "sparkle", onClick: noop },
      ],
    }),
  );
  assert.match(qa, /role="group" aria-label="Quick actions"/);
  assert.equal((qa.match(/<svg/g) ?? []).length, 2);
  assert.match(qa, /<span>Ask Claude<\/span>/);
});

test("Ring: progress against a goal or a limit, in words as well as the arc", () => {
  const steps = renderToStaticMarkup(h(Ring, { label: "Steps", value: 7500, target: 10000 }));
  assert.match(steps, /role="meter" aria-label="Steps"/);
  assert.match(steps, /aria-valuetext="7,500 of 10,000, 2,500 to go"/);
  assert.match(steps, /class="ring-fill"/);
  assert.match(renderToStaticMarkup(h(Ring, { label: "Steps", value: 12000, target: 10000 })), /goal met/);

  const eaten = renderToStaticMarkup(h(Ring, { label: "Eaten", value: 2400, target: 2300, kind: "limit", unit: "kcal" }));
  assert.match(eaten, /class="ring-fill over"/);
  assert.match(eaten, /100 over/);
  assert.match(renderToStaticMarkup(h(Ring, { label: "Eaten", value: 1800, target: 2300, kind: "limit" })), /500 left/);

  const none = renderToStaticMarkup(h(Ring, { label: "Steps", value: null, target: 10000 }));
  assert.match(none, /no data/);
  assert.doesNotMatch(none, /ring-fill/, "no arc without a value");
  assert.doesNotMatch(renderToStaticMarkup(h(Ring, { label: "Steps", value: 5000, target: null })), /ring-fill/, "no arc without a target");
});

test("greeting: Hi with the first name when there is one", () => {
  assert.equal(greeting("Alex Rivera"), "Hi, Alex");
  assert.equal(greeting("Sam"), "Hi, Sam");
  assert.equal(greeting(null), "Hi");
  assert.equal(greeting("  "), "Hi");
});

// Consistency rules: screens use the shared frame, not their own copies of it.
const SRC = resolve(import.meta.dirname, "../src");
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (f.endsWith(".tsx")) out.push(p);
  }
  return out;
}
const screens = walk(SRC).filter((f) => !f.endsWith("Gallery.tsx") && !f.includes(join("src", "ui")));
const rel = (f: string) =>
  f
    .slice(SRC.length + 1)
    .split("\\")
    .join("/");

test("screens title themselves with PageHeader, never their own <h1>", () => {
  assert.deepEqual(screens.filter((f) => /<h1[\s>]/.test(readFileSync(f, "utf8"))).map(rel), []);
});

test("screens switch views with SubTabs and Segmented, not hand-made tab rows", () => {
  assert.deepEqual(screens.filter((f) => /className="(tabs sub|segmented)"/.test(readFileSync(f, "utf8"))).map(rel), []);
});

test("screens draw icons with <Icon>, not inline SVG", () => {
  assert.deepEqual(screens.filter((f) => /<svg[\s>]/.test(readFileSync(f, "utf8"))).map(rel), []);
});

test("ScaleRating: five named steps, the chosen word shown, steps up to the choice lit", () => {
  const words = ["Very low", "Low", "OK", "Good", "Very good"];
  const html = renderToStaticMarkup(h(ScaleRating, { label: "Mood", value: 4, onChange: noop, words }));
  assert.match(html, /role="radiogroup" aria-label="Mood"/);
  assert.match(html, /<span class="muted small">Good<\/span>/);
  assert.equal((html.match(/aria-checked="true"/g) ?? []).length, 1);
  assert.match(html, /aria-checked="true" aria-label="4: Good" class="on"/);
  assert.equal((html.match(/class="on"/g) ?? []).length, 4);
  assert.match(renderToStaticMarkup(h(ScaleRating, { label: "Energy", value: null, onChange: noop, words })), /not set/);
});

test("Switch: a labelled checkbox with role switch, the whole row the tap target", () => {
  const on = renderToStaticMarkup(
    h(Switch, { checked: true, onChange: noop, label: "Photos", description: "Send the photos you attach", note: "needed for any chat" }),
  );
  assert.match(on, /^<label class="switch-row">/);
  assert.match(on, /<span class="switch-label">Photos<span class="muted small"> needed for any chat<\/span><\/span>/);
  assert.match(on, /Send the photos you attach/);
  assert.match(on, /<input type="checkbox" role="switch" class="switch" checked=""/);
  assert.doesNotMatch(renderToStaticMarkup(h(Switch, { checked: false, onChange: noop, label: "Photos" })), /checked=""/);
});

test("menu rows show a picture in place of the icon when given one", () => {
  const items = [{ id: "profile", label: "Profile", icon: "user" as const, picture: h("img", { alt: "me" }) }];
  const html = renderToStaticMarkup(h(MenuList, { groups: [{ items }], onOpen: noop }));
  assert.match(html, /<img alt="me"\/>/);
  assert.doesNotMatch(html, /menu-icon/);
});

test("profile pictures come from the phone's picker: no input forces the camera", () => {
  for (const f of ["src/screens/me/MeScreen.tsx", "src/screens/me/avatar.tsx"]) {
    const src = readFileSync(resolve(import.meta.dirname, "..", f), "utf8");
    assert.match(src, /type="file" accept="image\/\*"/, f);
    assert.doesNotMatch(src, /capture=/, `${f}: with capture Android opens only the camera`);
  }
});

test("web app: waits for the sync session, asks to connect without one, and lets the app through with one", () => {
  const opening = renderToStaticMarkup(h(() => connectGate({ session: undefined, connect: noop })));
  assert.doesNotMatch(opening, /Opening…|Loading/, "no loading screen while the session is read");
  assert.match(opening, /aria-busy="true"/);
  const connect = renderToStaticMarkup(h(() => connectGate({ session: null, connect: noop })));
  assert.match(connect, /<h1>Even<\/h1>/);
  assert.match(connect, /aria-label="Connect"/);
  assert.match(connect, /opened only here, in this browser/);
  assert.doesNotMatch(connect, /Loading…/, "no loading text while the lazy panel arrives");
  assert.equal(connectGate({ session: {} as SyncSession, connect: noop }), null);
});

test("each target brings its navigation: Android the tab bar without a gate, the web app the side menu behind its gate, listing every section", () => {
  const entry = (t: string) => readFileSync(resolve(import.meta.dirname, "../src/apps", t, "main.tsx"), "utf8");
  assert.match(entry("web"), /startApp\(\{ gate: \(state\) => connectGate\(state, notice\), Frame: SideNavFrame, navListsAll: true \}\)/);
  assert.match(entry("android"), /startApp\(\{ Frame: TabBarFrame, tabBar: true \}\);/);
  // The other target's navigation (and its styles) never reach a build.
  assert.doesNotMatch(entry("android"), /SideNav|web\.css/);
  assert.doesNotMatch(entry("web"), /TabBar|android\.css/);
});

test("the Claude connector page gives the address to add in Claude, or asks to set up sync first", () => {
  const off = renderToStaticMarkup(h(ConnectorSettings, { db: {} as never, session: null, onConnect: noop, onSync: async () => {}, version: 0 }));
  assert.match(off, /connect this device first/);
  const session = {
    serverUrl: "https://even.example/",
    accountId: "a",
    deviceId: "d",
    token: "t",
    email: "e",
    adk: "",
    identityPublic: "",
    identityPrivate: {},
  };
  const on = renderToStaticMarkup(
    h(ConnectorSettings, { db: {} as never, session: session as SyncSession, onConnect: noop, onSync: async () => {}, version: 0 }),
  );
  assert.match(on, /<code>https:\/\/even\.example\/mcp\/health<\/code>/);
  assert.match(on, /Add custom connector/);
});

test("with Coach off the tab bar and the side menu keep it, greyed out and not clickable", () => {
  const off = visibleTabs(false);
  assert.deepEqual(
    off.map((t) => t.id),
    TABS.map((t) => t.id),
  );
  assert.deepEqual(
    off.filter((t) => t.disabled).map((t) => t.id),
    ["coach"],
  );
  assert.deepEqual(visibleTabs(true), TABS);
  for (const slot of ["activity", "prep"] as const)
    assert.deepEqual(
      visibleTabs(false, slot)
        .filter((t) => t.disabled)
        .map((t) => t.id),
      ["coach"],
      slot,
    );
  const bar = renderToStaticMarkup(h(TabBar, { tab: "today", onTab: noop, tabs: off, onAdd: noop }));
  assert.match(bar, /<button[^>]*disabled=""[^>]*>.*?Coach/);
  const side = renderToStaticMarkup(h(SideNav, { tab: "today", onTab: noop, nav: navState({ docked: true }), account: null, tabs: off }));
  assert.match(side, /<button[^>]*data-area="coach"[^>]*disabled=""/);
});

test("drinks: each gets a kind for its icon from its name, or its strength when the name says nothing", () => {
  assert.equal(drinkKind("Cerveza", 5), "beer");
  assert.equal(drinkKind("Michelada", 4), "beer");
  assert.equal(drinkKind("Vino tinto", 13), "wine");
  assert.equal(drinkKind("Kalimotxo", 6.5), "wine");
  assert.equal(drinkKind("Ron con cola", 10), "mixed");
  assert.equal(drinkKind("Mojito", 12), "cocktail");
  assert.equal(drinkKind("Florero", 6.5), "beer");
  assert.equal(drinkKind("Something", 13), "wine");
  assert.equal(drinkKind("Something", 40), "mixed");
});
