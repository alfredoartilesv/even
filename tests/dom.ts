/**
 * A browser for the screen tests: happy-dom's window as the globals, React rendered into it with
 * act(), and the demo month of invented data (scripts/screens/demoSeed.ts) on a migrated database.
 * Import it first in a screen test, before React or a screen.
 */
import "./domGlobals";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { migratedDb } from "./helpers";
import { seedDemo } from "../scripts/screens/demoSeed";

/** The window's width, for the media queries and for how wide every observed element reports itself. */
let width = 1280;
const minWidth = (q: string) => {
  const m = /min-width:\s*([\d.]+)(rem|px)/.exec(q);
  return m ? Number(m[1]) * (m[2] === "rem" ? 16 : 1) : 0;
};
globalThis.matchMedia = ((query: string) => {
  const matches = width >= minWidth(query);
  return {
    matches,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  };
}) as typeof matchMedia;
class FixedResizeObserver {
  constructor(private readonly cb: ResizeObserverCallback) {}
  observe(el: Element) {
    this.cb([{ target: el, contentRect: { width, height: 800 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = FixedResizeObserver as unknown as typeof ResizeObserver;

/** "phone" is a Galaxy held upright, "desk" a computer's window: what useDesk and useMedia read. */
export function layout(kind: "phone" | "desk") {
  width = kind === "phone" ? 390 : 1280;
}

/** Lets the database promises and the effects they start settle. */
export async function settle(rounds = 6) {
  for (let i = 0; i < rounds; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

export interface Mounted {
  el: HTMLElement;
  root: Root;
  text: () => string;
  unmount: () => Promise<void>;
}

/** Renders into a fresh container; inside the web app's frame for a desk layout, as the app does. */
export async function mount(node: ReactElement, opts: { frame?: boolean } = {}): Promise<Mounted> {
  const el = document.createElement("div");
  if (opts.frame ?? width > 600) el.className = "app-frame";
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(node));
  await settle();
  return {
    el,
    root,
    text: () => el.textContent ?? "",
    unmount: async () => {
      await act(async () => root.unmount());
      el.remove();
    },
  };
}

/** The first element whose own text (or label) matches, among buttons and links first. */
export function find(scope: ParentNode, text: string | RegExp, selector = "button, a, [role=button], [role=tab], [role=radio], label, summary"): HTMLElement {
  const hit = findAll(scope, text, selector)[0];
  if (!hit) throw new Error(`nothing matches ${String(text)} in ${selector}`);
  return hit;
}
export function findAll(
  scope: ParentNode,
  text: string | RegExp,
  selector = "button, a, [role=button], [role=tab], [role=radio], label, summary",
): HTMLElement[] {
  const ok = (s: string) => (typeof text === "string" ? s.trim() === text || s.includes(text) : text.test(s));
  return [...scope.querySelectorAll<HTMLElement>(selector)].filter((e) => ok(e.getAttribute("aria-label") ?? "") || ok(e.textContent ?? ""));
}

export async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle(3);
}

/** Types into a controlled input or textarea as a person would: React sees an input event. */
export async function type(el: Element, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await settle();
}

/** Clicks every button in turn (but those that leave, sign out or delete), to reach each panel a screen opens. */
export async function clickAround(m: Mounted, skip: RegExp = /sign out|log out|disconnect|delete|remove|erase|reset/i, limit = 60) {
  const seen = new Set<string>();
  for (let i = 0; i < limit; i++) {
    const next = [...m.el.querySelectorAll<HTMLElement>("button, [role=tab], [role=radio], summary")].find((b) => {
      const key = (b.getAttribute("aria-label") ?? "") + "|" + (b.textContent ?? "");
      return !seen.has(key) && !skip.test(key) && !(b as HTMLButtonElement).disabled;
    });
    if (!next) return;
    seen.add((next.getAttribute("aria-label") ?? "") + "|" + (next.textContent ?? ""));
    await click(next);
  }
}

/** A migrated database holding the demo month (invented data only). */
export async function demoDb() {
  const { db } = await migratedDb();
  await seedDemo(db);
  return db;
}

export const h = createElement;

/**
 * Runs the clock as if it were `day` at noon, still ticking, so a test that needs the demo's runs
 * or a full week does not fail on 1 January (the demo year then has one day). Returns the way back.
 */
export function clockAt(day: string): () => void {
  const Real = Date;
  const offset = Real.parse(`${day}T12:00:00Z`) - Real.now();
  class Shifted extends Real {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(Real.now() + offset);
      else super(...(args as [string]));
    }
    static override now() {
      return Real.now() + offset;
    }
  }
  globalThis.Date = Shifted as DateConstructor;
  return () => {
    globalThis.Date = Real;
  };
}

/** Waits until the text shows (slow work such as a backup's key derivation), up to a limit. */
export async function waitForText(m: Mounted, re: RegExp, ms = 20_000) {
  const end = Date.now() + ms;
  while (!re.test(m.text()) && Date.now() < end) await settle(2);
  return re.test(m.text());
}
