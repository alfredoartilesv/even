import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { addDays } from "../core/tz";

/**
 * The shared pieces of the 2.0 design (v2.css): a sheet from below that closes when tapped above
 * (no Close button), the notice at the bottom with Undo for a few seconds, the period switch, and
 * one calendar and clock used everywhere a day or a time is picked.
 */

// ---- Title and chart frame ----

/** A screen's title in the 2.0 header (beside a back arrow or a button). */
export const Title = ({ children }: { children: ReactNode }) => <h1 className="v-title">{children}</h1>;

/** First use's picture (board Start1): the food ring around the protein ring, a little filled. */
export const WelcomeRings = () => (
  <div className="v-start-art" aria-hidden>
    <svg width="230" height="230" viewBox="0 0 180 180">
      <circle cx="90" cy="90" r="75" fill="none" stroke="var(--v-track)" strokeWidth="18" />
      <circle cx="90" cy="90" r="75" fill="none" stroke="var(--v-food)" strokeWidth="18" strokeDasharray="180 471.2" transform="rotate(-90 90 90)" />
      <circle cx="90" cy="90" r="52" fill="none" stroke="var(--v-blue)" strokeWidth="10" strokeDasharray="230 326.7" transform="rotate(-90 90 90)" />
    </svg>
  </div>
);

/** Short lines from a block to its label beside it (Food's stack): decoration, hidden from screen readers. */
export function LeaderLines({ height, left, lines }: { height: number; left: number; lines: { key: string; from: number; to: number }[] }) {
  return (
    <svg width="30" height={height} aria-hidden style={{ position: "absolute", left, top: 0 }}>
      {lines.map((l) => (
        <path key={l.key} d={`M3 ${l.from.toFixed(1)}L24 ${l.to.toFixed(1)}`} stroke="var(--v-border)" fill="none" />
      ))}
    </svg>
  );
}

/** The frame of a chart drawn by a screen: an image with a name, or a group of tappable marks. */
export function Chart({
  w,
  h,
  label,
  group,
  style,
  children,
}: {
  w: number;
  h: number;
  label: string;
  group?: boolean;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" role={group ? "group" : "img"} aria-label={label} style={style}>
      {children}
    </svg>
  );
}

// ---- Sheet ----

/** side: on a computer in the web app it opens as a panel at the right (notifications, web canvas 24 Dec 2026); elsewhere as any sheet. */
export function Sheet({
  title,
  onClose,
  children,
  label,
  side,
}: {
  title?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  label?: string;
  side?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [onClose]);
  return (
    <div className={side ? "v-sheet-wrap v-side" : "v-sheet-wrap"}>
      <button type="button" className="v-sheet-above" aria-label="Close" onClick={onClose} />
      <div ref={ref} className="v-sheet" role="dialog" aria-modal="true" aria-label={label ?? (typeof title === "string" ? title : undefined)} tabIndex={-1}>
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </div>
  );
}

// ---- Notice with Undo ----

interface Notice {
  text: string;
  undo?: () => void | Promise<void>;
  /** A second action beside Undo (the canvas's "4 in the fridge, 2 frozen · Change · Undo"). */
  extra?: { label: string; run: () => void };
  id: number;
}

type Say = (text: string, undo?: () => void | Promise<void>, extra?: { label: string; run: () => void }) => void;
const NoticeContext = createContext<Say>(() => {});

/** say("Saved", undo): the notice at the bottom, with Undo when there is something to undo. */
export const useSay = () => useContext(NoticeContext);

const NOTICE_MS = 6_000;

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [n, setN] = useState<Notice | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    if (!n) return;
    const t = setTimeout(() => setN((cur) => (cur?.id === n.id ? null : cur)), NOTICE_MS);
    return () => clearTimeout(t);
  }, [n]);
  const say = useCallback<Say>((text, undo, extra) => setN({ text, undo, extra, id: ++seq.current }), []);
  return (
    <NoticeContext.Provider value={say}>
      {children}
      {n && (
        <div className="v-toast" role="status">
          <span>{n.text}</span>
          {n.extra && (
            <button
              type="button"
              onClick={() => {
                const x = n.extra!;
                setN(null);
                x.run();
              }}
            >
              {n.extra.label}
            </button>
          )}
          {n.undo && (
            <button
              type="button"
              onClick={() => {
                const u = n.undo!;
                setN(null);
                void u();
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </NoticeContext.Provider>
  );
}

// ---- Period switch ----

export function Seg<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="v-seg" role="group" aria-label={label}>
      {items.map((i) => (
        <button key={i.id} type="button" aria-pressed={i.id === value} onClick={() => onChange(i.id)}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

// ---- Small icons drawn as in the design ----

const P = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;
export const Svg = {
  back: (
    <svg width="20" height="20" viewBox="0 0 20 20" strokeWidth="2.2" aria-hidden {...P}>
      <path d="M12.5 4 6.5 10l6 6" />
    </svg>
  ),
  next: (
    <svg width="20" height="20" viewBox="0 0 20 20" strokeWidth="2.2" aria-hidden {...P}>
      <path d="m7.5 4 6 6-6 6" />
    </svg>
  ),
  chev: (
    <svg width="10" height="16" viewBox="0 0 10 16" strokeWidth="2" aria-hidden {...P}>
      <path d="m2 2 6 6-6 6" />
    </svg>
  ),
  down: (
    <svg width="12" height="12" viewBox="0 0 12 12" strokeWidth="2" aria-hidden {...P}>
      <path d="m2 4 4 4 4-4" />
    </svg>
  ),
  cal: (
    <svg width="18" height="18" viewBox="0 0 20 20" strokeWidth="1.8" aria-hidden {...P}>
      <rect x="3" y="4" width="14" height="13" rx="2" />
      <path d="M3 8h14M7 2.5v3M13 2.5v3" />
    </svg>
  ),
  sync: (
    <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="1.9" aria-hidden {...P}>
      <path d="M20 11a8 8 0 0 0-14.3-4L3.5 9.5M3.5 4.5v5h5M4 13a8 8 0 0 0 14.3 4l2.2-2.5M20.5 19.5v-5h-5" />
    </svg>
  ),
  bell: (
    <svg width="22" height="22" viewBox="0 0 22 22" strokeWidth="1.8" aria-hidden {...P}>
      <path d="M5 9a6 6 0 0 1 12 0c0 5 2 6 2 6H3s2-1 2-6" />
      <path d="M9 18.5a2.2 2.2 0 0 0 4 0" />
    </svg>
  ),
  gear: (
    <svg width="24" height="24" viewBox="0 0 24 24" strokeWidth="1.8" aria-hidden {...P}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-2.88 1.2V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-2.9-1.2l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.2-2.9l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 2.9 1.2l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 20.9 10H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
    </svg>
  ),
  search: (
    <svg width="22" height="22" viewBox="0 0 22 22" strokeWidth="1.9" aria-hidden {...P}>
      <circle cx="9.5" cy="9.5" r="6" />
      <path d="m14 14 5 5" />
    </svg>
  ),
  pencil: (
    <svg width="18" height="18" viewBox="0 0 18 18" strokeWidth="1.8" aria-hidden {...P}>
      <path d="M11.5 3.5l3 3L6 15H3v-3z" />
    </svg>
  ),
  plus: (
    <svg width="18" height="18" viewBox="0 0 18 18" strokeWidth="2" aria-hidden {...P}>
      <path d="M9 3.5v11M3.5 9h11" />
    </svg>
  ),
  clock: (
    <svg width="20" height="20" viewBox="0 0 20 20" strokeWidth="1.9" aria-hidden {...P}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 6v4.2l2.6 1.6" />
    </svg>
  ),
  snow: (
    <svg width="14" height="14" viewBox="0 0 16 16" strokeWidth="1.6" aria-label="Frozen" role="img" {...P}>
      <path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6 2.8 8 4.5l2-1.7M6 13.2l2-1.7 2 1.7" />
    </svg>
  ),
  tick: (
    <svg width="14" height="14" viewBox="0 0 14 14" strokeWidth="2.4" aria-hidden {...P}>
      <path d="m2.5 7.5 3 3 6-7" />
    </svg>
  ),
};

// ---- Days ----

const utc = (day: string) => new Date(`${day}T12:00:00Z`);
export const fmtShort = (day: string) => utc(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** "Thu". Android's WebView writes "Thu, 24 Dec" for fmtShort, so never cut the weekday out of it. */
export const fmtWeekday = (day: string) => utc(day).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
/** A day as the canvas writes it everywhere, "Wed 23 Dec" (no "Today": the day itself). */
export const fmtDay = (day: string) => `${fmtWeekday(day)} ${fmtDM(day)}`;
/** A span as the canvas writes it: "16–22 Dec" in one month, "25 Nov–22 Dec" across two. */
export const fmtSpan = (from: string, to: string) =>
  from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${fmtDM(to)}` : `${fmtDM(from)}–${fmtDM(to)}`;
export const fmtDM = (day: string) => utc(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const fmtMonth = (month: string) => utc(`${month}-01`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
export const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const int = (n: number) => Math.round(n).toLocaleString("en-GB");

/** Monday first, the weeks of a month as day strings ("" for the padding). */
export function monthCells(month: string): string[] {
  const first = `${month}-01`;
  const pad = (utc(first).getUTCDay() + 6) % 7;
  const cells: string[] = Array(pad).fill("");
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) cells.push(d);
  while (cells.length % 7) cells.push("");
  return cells;
}

const addMonth = (month: string, n: number) => {
  const d = utc(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

const WDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/** A month of days. Days outside min..max cannot be picked. */
export function Calendar({
  selected,
  inRange,
  onPick,
  min,
  max,
  today,
  start,
}: {
  selected: (day: string) => boolean;
  inRange?: (day: string) => boolean;
  onPick: (day: string) => void;
  min: string;
  max: string;
  today: string;
  start: string;
}) {
  const [month, setMonth] = useState(start.slice(0, 7));
  const cells = useMemo(() => monthCells(month), [month]);
  return (
    <div>
      <div className="v-cal-head">
        <button
          type="button"
          className="v-icon-btn"
          aria-label="Previous month"
          disabled={month <= min.slice(0, 7)}
          onClick={() => setMonth(addMonth(month, -1))}
        >
          {Svg.back}
        </button>
        <span>{fmtMonth(month)}</span>
        <button type="button" className="v-icon-btn" aria-label="Next month" disabled={month >= max.slice(0, 7)} onClick={() => setMonth(addMonth(month, 1))}>
          {Svg.next}
        </button>
      </div>
      <div className="v-cal">
        {WDAYS.map((d, i) => (
          <span key={i} aria-hidden>
            {d}
          </span>
        ))}
        {cells.map((d, i) =>
          d ? (
            <button
              key={d}
              type="button"
              className={[selected(d) ? "v-on" : inRange?.(d) ? "v-in" : "", d === today ? "v-today" : ""].join(" ").trim() || undefined}
              aria-pressed={selected(d)}
              aria-label={fmtShort(d)}
              disabled={d < min || d > max}
              onClick={() => onPick(d)}
            >
              {Number(d.slice(8))}
            </button>
          ) : (
            <span key={`p${i}`} />
          ),
        )}
      </div>
    </div>
  );
}

/**
 * Choose dates: the first tap picks a day, the second shows the range at once; the same day tapped
 * twice shows that day.
 */
export function RangeSheet({
  min,
  max,
  today,
  start,
  onDay,
  onRange,
  onClose,
}: {
  min: string;
  max: string;
  today: string;
  start: string;
  onDay: (day: string) => void;
  onRange: (from: string, to: string) => void;
  onClose: () => void;
}) {
  const [a, setA] = useState<string | null>(null);
  return (
    <Sheet title="Choose dates" onClose={onClose}>
      <p className="v-muted v-small" style={{ margin: 0 }}>
        {a ? "Now the last day, or the same day again." : "Tap the first day."}
      </p>
      <Calendar
        selected={(d) => d === a}
        onPick={(d) => {
          if (!a) return setA(d);
          if (d === a) return onDay(d);
          onRange(d < a ? d : a, d < a ? a : d);
        }}
        min={min}
        max={max}
        today={today}
        start={start}
      />
    </Sheet>
  );
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** The shared calendar and clock (CT6): a day and a time, for an entry, a weigh-in or a trip. */
export function DateTimeSheet({
  title,
  day,
  time,
  min,
  max,
  today,
  onSave,
  onClose,
}: {
  title: string;
  day: string;
  /** "HH:MM" */
  time: string;
  min: string;
  max: string;
  today: string;
  onSave: (day: string, time: string) => void;
  onClose: () => void;
}) {
  // The canvas's clock and calendar (board CT6): the day, the hour and the minutes in one row; the
  // hour on a 24-hour dial (1 to 12 outside, 13 to 00 inside), then the minutes by five with a
  // minute either way; a tap on the day opens the month.
  const [d, setD] = useState(day);
  const [h, setH] = useState(Number(time.slice(0, 2)));
  const [m, setM] = useState(Number(time.slice(3, 5)));
  const [mode, setMode] = useState<"h" | "m" | "d">("h");
  const at = (i: number, n: number, r: number) => {
    const a = (i / n) * 2 * Math.PI;
    return { x: 140 + r * Math.sin(a), y: 140 - r * Math.cos(a) };
  };
  const inner = (x: number) => x === 0 || x > 12;
  const hand = mode === "h" ? at(h % 12, 12, inner(h) ? 76 : 116) : at(m, 60, 116);
  const dial =
    mode === "h"
      ? Array.from({ length: 24 }, (_, x) => ({ v: x, label: x ? String(x) : "00", p: at(x % 12, 12, inner(x) ? 76 : 116), small: inner(x), on: x === h }))
      : Array.from({ length: 12 }, (_, i) => ({ v: i * 5, label: pad2(i * 5), p: at(i, 12, 116), small: false, on: i * 5 === m }));
  const when = `${fmtWeekday(d)} ${fmtDM(d)}, ${pad2(h)}:${pad2(m)}`;
  return (
    <Sheet
      label={title}
      title={
        <span className="v-title-edit">
          <span>{title}</span>
          <button type="button" className="v-link" style={{ fontWeight: 600 }} onClick={onClose}>
            Cancel
          </button>
        </span>
      }
      onClose={onClose}
    >
      <div className="v-dt-row">
        <button type="button" className="v-dt-day" aria-pressed={mode === "d"} aria-label={`Day, ${fmtShort(d)}`} onClick={() => setMode("d")}>
          {fmtWeekday(d)} {fmtDM(d)}
        </button>
        <button type="button" className="v-dt-num" aria-pressed={mode === "h"} aria-label={`Hour ${pad2(h)}`} onClick={() => setMode("h")}>
          {pad2(h)}
        </button>
        <b style={{ fontSize: 28 }}>:</b>
        <button type="button" className="v-dt-num" aria-pressed={mode === "m"} aria-label={`Minutes ${pad2(m)}`} onClick={() => setMode("m")}>
          {pad2(m)}
        </button>
      </div>
      <div className="v-dt-panel">
        {mode === "d" ? (
          <Calendar
            selected={(x) => x === d}
            onPick={(x) => {
              setD(x);
              setMode("h");
            }}
            min={min}
            max={max}
            today={today}
            start={d}
          />
        ) : (
          <>
            <div className="v-dial" role="group" aria-label={mode === "h" ? "Hour" : "Minutes"}>
              <svg width="280" height="280" viewBox="0 0 280 280" aria-hidden>
                <line x1="140" y1="140" x2={hand.x} y2={hand.y} stroke="var(--v-ink)" strokeWidth="2" />
                <circle cx="140" cy="140" r="4" fill="var(--v-ink)" />
                <circle cx={hand.x} cy={hand.y} r="20" fill="var(--v-ink)" />
              </svg>
              {dial.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  className={`v-dial-n${q.on ? " v-on" : ""}${q.small ? " v-small-n" : ""}`}
                  style={{ left: q.p.x - 20, top: q.p.y - 20 }}
                  aria-label={mode === "h" ? `${pad2(q.v)} hours` : `${q.v} minutes`}
                  onClick={() => {
                    if (mode === "h") {
                      setH(q.v);
                      setMode("m");
                    } else setM(q.v);
                  }}
                >
                  {q.label}
                </button>
              ))}
            </div>
            {mode === "m" && (
              <div className="v-dt-step">
                <button type="button" className="v-btn-2" aria-label="One minute less" onClick={() => setM((x) => (x + 59) % 60)}>
                  −1
                </button>
                <span className="v-muted">minute</span>
                <button type="button" className="v-btn-2" aria-label="One minute more" onClick={() => setM((x) => (x + 1) % 60)}>
                  +1
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <button type="button" className="v-btn v-wide" style={{ marginTop: 10 }} onClick={() => onSave(d, `${pad2(h)}:${pad2(m)}`)}>
        Set {when}
      </button>
    </Sheet>
  );
}

// ---- Switch ----

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      style={{
        width: 52,
        height: 32,
        flex: "none",
        borderRadius: 16,
        border: 0,
        padding: 3,
        background: on ? "var(--v-ink)" : "var(--v-band)",
        cursor: "pointer",
        display: "flex",
        justifyContent: on ? "flex-end" : "flex-start",
      }}
    >
      <span style={{ width: 26, height: 26, borderRadius: 13, background: "var(--v-bg)" }} />
    </button>
  );
}

/** A number typed in place that saves by itself once the owner stops typing (Food's entry sheet). */
export function AutoNumber({
  value,
  onSave,
  label,
  unit,
  min = 0,
  max = 100_000,
}: {
  value: number | null;
  onSave: (v: number | null) => void;
  label: string;
  unit?: string;
  min?: number;
  max?: number;
}) {
  const [text, setText] = useState(value === null ? "" : String(Math.round(value * 10) / 10));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value === null ? "" : String(Math.round(value * 10) / 10));
    }
  }, [value]);
  useEffect(() => {
    const v = text.trim() === "" ? null : Number(text.replace(",", "."));
    if (v === last.current || (v !== null && (!Number.isFinite(v) || v < min || v > max))) return;
    const t = setTimeout(() => {
      last.current = v;
      onSave(v);
    }, 700);
    return () => clearTimeout(t);
  }, [text, min, max, onSave]);
  return (
    <label className="v-field" style={{ marginTop: 0 }}>
      <span className="v-muted v-small">
        {label}
        {unit ? `, ${unit}` : ""}
      </span>
      <input className="v-input" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
    </label>
  );
}

/** A macro (or any figure) against its goal: name, the value over the goal, and a bar that fills toward it. */
export interface MacroFigure {
  name: string;
  v: number | null;
  goal: number | null;
}

/** Protein, carbs and fat as columns, each against its target (Food's head and Today's averages). */
export function MacroFigures({ items, className }: { items: MacroFigure[]; className: string }) {
  return (
    <div className={className}>
      {items.map((m) => (
        <div key={m.name}>
          <div className="v-muted" style={{ fontSize: 12 }}>
            {m.name}
          </div>
          <div style={{ fontSize: 15, fontWeight: 600, whiteSpace: "nowrap" }}>
            {m.v === null ? "–" : int(m.v)}
            {m.goal !== null && (
              <span className="v-muted" style={{ fontSize: 12, fontWeight: 500 }}>
                {" "}
                / {int(m.goal)}
              </span>
            )}
          </div>
          <div className="v-avg-bar">
            <i style={{ width: `${m.goal && m.v !== null ? Math.min(100, (m.v / m.goal) * 100) : 0}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
