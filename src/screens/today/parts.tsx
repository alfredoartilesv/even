import { useEffect, useState } from "react";
import { localDayStart } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import type { Dashboard } from "../../domain/dashboard/dashboard";
import { loadYearSummary, type YearSummary } from "../../domain/dashboard/year";
import { burnedLine, intradayEnergy, type BurnSession } from "../../domain/dashboard/intraday";
import type { FoodEntry } from "../../domain/food/food";
import type { DrinkEntry } from "../../domain/alcohol/alcohol";
import { saveDayNote, SCALE, type DayNote } from "../../domain/journal/entries";
import { addMove, undoMove } from "../../domain/mealprep/mealPrep";
import type { EnergySnapshot } from "../../domain/energy/snapshots";
import { timeZone, today } from "../../ui/common";
import type { CSSProperties } from "react";
import { Chart, fmtTime, int, Svg, useSay } from "../../ui/kit";
import type { ShoppingList } from "../../domain/mealprep/lists";
import { Scrub } from "../../ui/scrub";

/** The pieces Today shows on the phone and on a computer alike: the ring, the macros, How are you, eaten against burned and the four lines from the watch. */

const R = 75;
const C = 2 * Math.PI * R;

export function Ring({ food, drinks, target, label }: { food: number; drinks: number; target: number | null; label: string }) {
  const eaten = food + drinks;
  const scale = target && target > 0 ? Math.max(target, eaten) : eaten || 1;
  const fa = (food / scale) * C;
  const da = (drinks / scale) * C;
  const big = target ? Math.abs(target - eaten) : eaten;
  const unit = target ? (eaten > target ? `over ${int(target)}` : `left of ${int(target)}`) : "kcal eaten";
  return (
    <div className="v-ring">
      <Chart w={170} h={170} label={label}>
        <g transform="rotate(-90 85 85)" fill="none" strokeWidth="17">
          <circle cx="85" cy="85" r={R} stroke="var(--v-track)" />
          <circle cx="85" cy="85" r={R} stroke="var(--v-food)" strokeDasharray={`${fa} ${C}`} />
          <circle cx="85" cy="85" r={R} stroke="var(--v-drink)" strokeDasharray={`${da} ${C}`} strokeDashoffset={-fa} />
        </g>
      </Chart>
      <div className="v-ring-mid">
        <span className="v-big">{int(big)}</span>
        <small>{unit}</small>
      </div>
    </div>
  );
}

export function Macros({ rows }: { rows: { name: string; v: number | null; goal: number | null; unit?: string }[] }) {
  return (
    <div className="v-macros">
      {rows.map((m) => {
        const w = m.goal && m.v !== null ? Math.min(100, (m.v / m.goal) * 100) : 0;
        return (
          <div key={m.name}>
            <div className="v-macro-top">
              <span className="v-muted">{m.name}</span>
              <b>
                {m.v === null ? "–" : int(m.v)}
                {m.goal ? <small> / {int(m.goal)}</small> : <small> {m.unit ?? "g"}</small>}
              </b>
            </div>
            <div className="v-bar">
              <div style={{ width: `${w}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Mood and energy, 1 to 5: saved at the second tap; the block goes once both are in. */
export function HowAreYou({ db, day, note, onChanged }: { db: SqlDriver; day: string; note: DayNote | null; onChanged: () => void }) {
  const say = useSay();
  const [mood, setMood] = useState<number | null>(note?.mood ?? null);
  const [energy, setEnergy] = useState<number | null>(note?.energy ?? null);
  const save = async (m: number | null, e: number | null) => {
    if (m === null || e === null) return;
    const before = note;
    await saveDayNote(db, { day, mood: m, energy: e, body: before?.body ?? "" }, today());
    onChanged();
    say("Saved", async () => {
      await saveDayNote(db, { day, mood: before?.mood ?? null, energy: before?.energy ?? null, body: before?.body ?? "" }, today());
      onChanged();
    });
  };
  const row = (name: string, v: number | null, set: (n: number) => void) => (
    <div className="v-rate" role="group" aria-label={name}>
      <span>{name}</span>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" aria-pressed={v === n} aria-label={`${name} ${n}, ${SCALE[n - 1]}`} onClick={() => set(n)}>
          {n}
        </button>
      ))}
    </div>
  );
  return (
    <section aria-label="How are you" className="v-quiet">
      <b style={{ fontSize: 16 }}>How are you?</b>
      {row("Mood", mood, (n) => (setMood(n), void save(n, energy)))}
      {row("Energy", energy, (n) => (setEnergy(n), void save(mood, n)))}
    </section>
  );
}

// ---- Eaten against burned ----

const W = 320;
const H = 120;

export function Balance({
  d,
  day,
  isToday,
  food,
  drinks,
  snaps,
  sessions,
}: {
  d: Dashboard;
  day: string;
  isToday: boolean;
  food: FoodEntry[];
  drinks: DrinkEntry[];
  snaps: EnergySnapshot[];
  sessions: BurnSession[];
}) {
  const tz = timeZone();
  const eatenK = (d.eaten.total ?? 0) || food.reduce((s, f) => s + (f.calories ?? 0), 0) + drinks.reduce((s, x) => s + x.kcal, 0);
  const burnedK = d.burned.total;
  const pts = intradayEnergy(
    day,
    tz,
    [...food.map((f) => ({ atMs: f.eatenAtMs, kcal: f.calories ?? 0 })), ...drinks.map((x) => ({ atMs: x.drunkAtMs, kcal: x.kcal }))],
    burnedK,
    isToday ? Date.now() : null,
  );
  const { startMs } = localDayStart(day, tz);
  // Burned so far, as each sync left it, climbing at each workout's hours; a past day ends on its final total (domain/dashboard/intraday.ts).
  const burnedPts = burnedLine(snaps, startMs, burnedK, pts, isToday, sessions);
  const endMin = pts[pts.length - 1]?.minute ?? 1440;
  const lastBurn = burnedPts[burnedPts.length - 1];
  const estimate = isToday && lastBurn && lastBurn[0] > 60 ? (lastBurn[1] * 1440) / lastBurn[0] : null;
  const target = d.targets.kcal;
  const top = Math.max(1, eatenK, burnedK ?? 0, estimate ?? 0, target ?? 0) * 1.18;
  const x = (m: number) => (m / 1440) * W;
  const y = (k: number) => H - (k / top) * H;
  const eatenPath = pts.map((p, i) => `${i ? "L" : "M"}${x(p.minute).toFixed(1)},${y(p.eaten).toFixed(1)}`).join(" ");
  const burnPath = burnedPts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ");
  const gap =
    burnedPts.length > 1
      ? `${eatenPath} L${x(endMin).toFixed(1)},${y(lastBurn![1]).toFixed(1)} ${[...burnedPts]
          .reverse()
          .map((p) => `L${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`)
          .join(" ")} Z`
      : "";
  // A finger on the chart picks a time, every quarter of an hour (story S04).
  const [pick, setPick] = useState<number | null>(null);
  // The slider spans the whole day, as the chart does, so the pick sits under the finger; past now it stays at now.
  const steps = 97;
  // Slid to now or past it, the chart shows the day so far again: no button needed to get back (the owner, 24 Dec 2026).
  const atMin = pick === null || pick * 15 >= endMin ? null : pick * 15;
  const eatenAt = (m: number) => pts.reduce((v, p) => (p.minute <= m ? p.eaten : v), 0);
  const burnedAt = (m: number) => {
    if (burnedPts.length === 0) return null;
    const i = burnedPts.findIndex((p) => p[0] >= m);
    if (i === -1) return burnedPts[burnedPts.length - 1][1];
    if (i === 0) return burnedPts[0][1];
    const [m0, k0] = burnedPts[i - 1];
    const [m1, k1] = burnedPts[i];
    return k0 + ((k1 - k0) * (m - m0)) / (m1 - m0 || 1);
  };
  const shownEaten = atMin === null ? eatenK : eatenAt(atMin);
  const shownBurned = atMin === null ? burnedK : burnedAt(atMin);
  const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const bal = shownBurned !== null ? shownEaten - shownBurned : null;
  // No dots where each sync left the burned line: the owner wants one continuous line (24 Dec 2026).
  return (
    <section aria-label="Eaten and burned" className="v-section">
      <div className="v-bal-head">
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span className="v-bal-big">{bal === null ? "–" : signed(bal)}</span>
          <span className="v-muted" style={{ fontSize: 14 }}>
            {atMin === null ? "balance" : `balance at ${clock(atMin)}`}
          </span>
        </div>
        <div style={{ display: "flex", gap: 16 }}>
          <div>
            <div className="v-bal-key">
              <i style={{ width: 9, height: 9, borderRadius: 2, background: "var(--v-food)" }} />
              Eaten
            </div>
            <div className="v-bal-num">{int(shownEaten)}</div>
          </div>
          <div>
            <div className="v-bal-key">
              <i style={{ width: 12, height: 3, borderRadius: 2, background: "var(--v-blue)" }} />
              Burned
            </div>
            <div className="v-bal-num">{shownBurned === null ? "–" : int(shownBurned)}</div>
          </div>
        </div>
      </div>
      <div className="v-scrub-wrap">
        <Chart
          w={W}
          h={H + 16}
          label={`Eaten ${int(eatenK)} kcal, burned ${burnedK === null ? "unknown" : int(burnedK)} kcal`}
          style={{ marginTop: 8, overflow: "visible" }}
        >
          {gap && <path d={gap} fill="var(--v-blue)" fillOpacity="0.14" />}
          <line x1="0" x2={W} y1={H} y2={H} stroke="var(--v-border)" strokeWidth="1" />
          {target && (
            <>
              <line x1="0" x2={W} y1={y(target)} y2={y(target)} stroke="var(--v-ink)" strokeWidth="1" strokeDasharray="2 4" />
              <text x="0" y={y(target) - 5} fontSize="11" fontWeight="600" fill="var(--v-ink)">
                Target {int(target)}
              </text>
            </>
          )}
          {burnPath && <path d={burnPath} fill="none" stroke="var(--v-blue)" strokeWidth="2.5" strokeLinejoin="round" />}
          {estimate !== null && lastBurn && (
            <>
              <line x1={x(lastBurn[0])} y1={y(lastBurn[1])} x2={W} y2={y(estimate)} stroke="var(--v-blue)" strokeWidth="2" strokeDasharray="3 3" />
              <text x={W} y={y(estimate) - 7} textAnchor="end" fontSize="11" fill="var(--v-muted)">
                est. {int(Math.round(estimate / 50) * 50)}
              </text>
            </>
          )}
          <path d={eatenPath} fill="none" stroke="var(--v-food)" strokeWidth="2.5" strokeLinejoin="round" />
          {["00:00", "06:00", "12:00", "18:00", "24:00"].map((h, i) => (
            <text key={h} x={(i * W) / 4} y={H + 13} fontSize="11" fill="var(--v-muted)" textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}>
              {h}
            </text>
          ))}
          {atMin !== null && (
            <>
              <line x1={x(atMin)} x2={x(atMin)} y1="0" y2={H} stroke="var(--v-ink)" strokeWidth="1" />
              <circle cx={x(atMin)} cy={y(shownEaten)} r="4" fill="var(--v-food)" stroke="var(--v-bg)" strokeWidth="1.5" />
              {shownBurned !== null && <circle cx={x(atMin)} cy={y(shownBurned)} r="4" fill="var(--v-blue)" stroke="var(--v-bg)" strokeWidth="1.5" />}
            </>
          )}
        </Chart>
        <Scrub
          steps={steps}
          value={pick}
          onChange={setPick}
          label="Pick a time of the day"
          text={atMin === null ? undefined : `${clock(atMin)}: eaten ${int(shownEaten)}, burned ${shownBurned === null ? "unknown" : int(shownBurned)}`}
        />
      </div>
    </section>
  );
}

// ---- The four lines ----

export const hm = (s: number) => {
  const m = Math.round(s / 60);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

/** Where a value sits against the owner's last 4 weeks: the band is the middle half of those days. */
function rangeTrack(v: number, past: number[]): { p: number; q1: number; q3: number } | null {
  const xs = past.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (xs.length < 4) return null;
  const lo = Math.min(xs[0], v);
  const hi = Math.max(xs[xs.length - 1], v);
  const span = hi - lo || 1;
  const at = (q: number) => xs[Math.min(xs.length - 1, Math.floor(q * (xs.length - 1)))];
  const pos = (n: number) => ((n - lo) / span) * 100;
  return { p: pos(v), q1: pos(at(0.25)), q3: pos(at(0.75)) };
}

export function Lines({ d, usual, avg = false }: { d: Dashboard; usual: Dashboard | null; avg?: boolean }) {
  // A range shows each number as a day's average, set against the same 4 weeks as a single day.
  const v = (f: { total: number | null; avg: number | null }) => (avg ? f.avg : f.total);
  const past = (k: "steps" | "sleep" | "bodyBatteryHigh" | "restingHr") =>
    !usual
      ? []
      : k === "steps"
        ? usual.days.map((x) => x.steps).filter((n): n is number => n !== null)
        : usual.body[k].trend.filter((n): n is number => n !== null);
  const row = (
    name: string,
    k: "steps" | "sleep" | "bodyBatteryHigh" | "restingHr",
    f: { total: number | null; avg: number | null },
    fmt: (n: number) => string,
  ) => {
    const n = v(f);
    return { name, k, v: n, text: n === null ? "–" : fmt(n) };
  };
  const rows = [
    row("Steps", "steps", d.steps, int),
    row("Sleep", "sleep", d.body.sleep, hm),
    row("Body Battery", "bodyBatteryHigh", d.body.bodyBatteryHigh, int),
    row("Resting HR", "restingHr", d.body.restingHr, (n) => `${int(n)} bpm`),
  ];
  return (
    <section aria-label="Activity and recovery" className="v-section">
      {rows.map((r) => {
        const t = r.v === null ? null : rangeTrack(r.v, past(r.k));
        return (
          <div key={r.name} className="v-stat">
            <span>{r.name}</span>
            <span className="v-range" role="img" aria-label={t ? `${r.name} against your range of the last 4 weeks` : `${r.name}: no range yet`}>
              {t && (
                <>
                  <i style={{ left: `${t.q1}%`, width: `${Math.max(2, t.q3 - t.q1)}%` }} />
                  <em style={{ left: `${t.p}%` }} />
                </>
              )}
            </span>
            <b>{r.text}</b>
          </div>
        );
      })}
    </section>
  );
}

/** A balance with its sign, as the canvas writes it: −654, +458. */
export const signed = (n: number) => `${n < 0 ? "−" : "+"}${int(Math.abs(n))}`;

/** What a day takes, on the phone (DayView) and on a computer (DayDesk); each brings its own data shape. */
export interface DayProps<D> {
  db: SqlDriver;
  day: string;
  isToday: boolean;
  data: D;
  onFood: () => void;
  onShopping: () => void;
  onPrep: () => void;
  onChanged: () => void;
}

/** The open shopping list as one row, opening it. */
export function ShoppingRow({ list, onOpen }: { list: ShoppingList; onOpen: () => void }) {
  return (
    <button type="button" className="v-row-btn" onClick={onOpen}>
      <span className="v-grow">
        <b>Shopping</b> {list.name}
      </span>
      <span className="v-muted">{list.open} to buy</span>
      <span className="v-chev">{Svg.chev}</span>
    </button>
  );
}

/** One food or drink of the day, for the day's list. */
export interface DayEntry {
  id: string;
  at: number;
  name: string;
  k: number | null;
  /** Its macros in words, or "" for a drink or a food without them. */
  more: string;
  note: string;
}

/** The day's food and drinks as one list in time order; `macros` words a food's grams. */
export function dayEntries(
  food: FoodEntry[],
  drinks: DrinkEntry[],
  macros: (p: number, c: number, f: number) => string,
  order: "oldest" | "newest",
): DayEntry[] {
  const all: DayEntry[] = [
    ...food.map((f) => ({
      id: f.id,
      at: f.eatenAtMs,
      name: f.name,
      k: f.calories,
      more: [f.proteinG, f.carbsG, f.fatG].some((x) => x !== null) ? macros(f.proteinG ?? 0, f.carbsG ?? 0, f.fatG ?? 0) : "",
      note: f.notes ?? "",
    })),
    ...drinks.map((x) => ({ id: x.id, at: x.drunkAtMs, name: x.name, k: x.kcal as number | null, more: "", note: x.notes ?? "" })),
  ];
  return all.sort((a, b) => (order === "oldest" ? a.at - b.at : b.at - a.at));
}

/** The day's entries; a tap opens one in place with its macros, note and the way to change it. */
export function EntryList({
  entries,
  onFood,
  openClass,
  openStyle,
  style,
}: {
  entries: DayEntry[];
  onFood: () => void;
  openClass: string;
  openStyle?: CSSProperties;
  style?: CSSProperties;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <ul className="v-list" style={style}>
      {entries.map((e) => (
        <li key={e.id}>
          <button type="button" className="v-list-btn" aria-expanded={picked === e.id} onClick={() => setPicked(picked === e.id ? null : e.id)}>
            <span className="v-muted v-small">{fmtTime(e.at)}</span>
            <span>{e.name}</span>
            <b>{e.k === null ? "–" : int(e.k)}</b>
          </button>
          {picked === e.id && (
            <div className={openClass} style={openStyle}>
              {e.more && <div>{e.more}</div>}
              {e.note && <div>{e.note}</div>}
              <button type="button" className="v-link" onClick={onFood}>
                Change it in Food
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Eats one portion of the next meal prep batch, with Undo. */
export function useEatOne(db: SqlDriver, onChanged: () => void): (batchId: string) => Promise<void> {
  const say = useSay();
  return async (batchId) => {
    const id = await addMove(db, { batchId, kind: "eat", portions: 1, timeZone: timeZone() });
    onChanged();
    say("Logged", async () => {
      await undoMove(db, id);
      onChanged();
    });
  };
}

/** The year's summary for Year, on the phone and on a computer: loaded from the days up to today. */
export function useYearSummary(db: SqlDriver, d: Dashboard, from: string, to: string): YearSummary | null {
  const [y, setY] = useState<YearSummary | null>(null);
  useEffect(() => {
    const end = to > today() ? today() : to;
    void loadYearSummary(
      db,
      d.days.filter((x) => x.day >= from && x.day <= end),
      { from, to: end, stepsGoal: d.targets.steps ?? 8000, kcalTarget: d.targets.kcal },
    ).then(setY);
  }, [db, d, from, to]);
  return y;
}
