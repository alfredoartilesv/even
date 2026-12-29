import { createLogger } from "../core/log";
import { localDay } from "../core/tz";

export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const today = () => localDay(Date.now(), timeZone());

export type Msg = { kind: "ok" | "error"; text: string } | null;

/**
 * Turn an error from a screen action into the message shown to the owner, and log it.
 * Info level: most are input the core refused (and the core logs real failures itself).
 */
export function failed(err: unknown, scope: string): Msg {
  createLogger(`ui.${scope}`).info("action failed", { err });
  return { kind: "error", text: (err as Error)?.message ?? String(err) };
}

export function MsgLine({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <p className={msg.kind === "error" ? "error small" : "muted small"}>{msg.text}</p>;
}

/**
 * A day as its date, "Thu, Oct 23", on every day: never "today", "tomorrow" or "yesterday" (the
 * owner's choice, 9 Nov 2026), so a date reads the same wherever it is shown.
 */
export function fmtDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** An amount in the app currency ("€12.40"), or "12.40 XYZ" for a code the browser does not know. */
export function fmtMoney(n: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Empty input -> null, otherwise the number (NaN for junk, so callers can reject it). */
export const numOrNull = (s: string): number | null => (s.trim() === "" ? null : Number(s));
