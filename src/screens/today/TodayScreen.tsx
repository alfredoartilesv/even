import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { addDays, localDayStart } from "../../core/tz";
import { newestOnly } from "../../core/newest";
import type { SqlDriver } from "../../db/driver";
import { loadDashboardRange, type Dashboard } from "../../domain/dashboard/dashboard";
import { nextUp, todayCards, type NextUp } from "../../domain/dashboard/today";
import { intradayEnergy } from "../../domain/dashboard/intraday";
import { dayFood, type FoodEntry } from "../../domain/food/food";
import { listDrinks, type DrinkEntry } from "../../domain/alcohol/alcohol";
import { getDayNote, saveDayNote, SCALE, type DayNote } from "../../domain/journal/entries";
import { addMove, undoMove } from "../../domain/mealprep/mealPrep";
import { listLists, type ShoppingList } from "../../domain/mealprep/lists";
import { daySnapshots, type EnergySnapshot } from "../../domain/energy/snapshots";
import { loadIdentity } from "../../domain/settings/profile";
import { timeZone, today } from "../../ui/common";
import { Chart, Title, fmtDM, fmtShort, fmtWeekday, fmtTime, int, RangeSheet, Seg, Svg, useSay } from "../../ui/kit";

/**
 * Today (2.0): the day's ring and macros, tonight's portion, the latest entry, How are you, the
 * open shopping list, eaten against burned and the four lines from the watch. 7 days, 4 weeks and
 * Year show the same numbers across a run of days; Choose dates picks any run.
 */

export type Period = "day" | "7" | "28" | "year";

type View = { period: Period; from: string; to: string };

const PERIODS: { id: Period; label: string }[] = [
  { id: "day", label: "Today" },
  { id: "7", label: "7 days" },
  { id: "28", label: "4 weeks" },
  { id: "year", label: "Year" },
];

const yearOf = (day: string) => day.slice(0, 4);

/** The view a period opens at, ending on a day. */
export function viewFor(period: Period, end: string, first: string): View {
  if (period === "day") return { period, from: end, to: end };
  if (period === "year") {
    const y = yearOf(end);
    const from = `${y}-01-01` < first ? first : `${y}-01-01`;
    return { period, from, to: `${y}-12-31` };
  }
  const n = period === "7" ? 7 : 28;
  return { period, from: addDays(end, -(n - 1)), to: end };
}

/** One step back (-1) or on (+1). */
export function shiftView(v: View, dir: 1 | -1, first: string): View {
  if (v.period === "year") return viewFor("year", `${Number(yearOf(v.from)) + dir}-06-30`, first);
  const n = Math.round((Date.parse(v.to) - Date.parse(v.from)) / 86_400_000) + 1;
  return { period: v.period, from: addDays(v.from, n * dir), to: addDays(v.to, n * dir) };
}

let remembered: View | null = null;

interface Loaded {
  d: Dashboard;
  /** The 4 weeks before the day, for the "your range" tracks. */
  usual: Dashboard | null;
  food: FoodEntry[];
  drinks: DrinkEntry[];
  note: DayNote | null;
  next: NextUp | null;
  list: ShoppingList | null;
  snaps: EnergySnapshot[];
}

export interface TodayProps {
  db: SqlDriver;
  version: number;
  /** The sync button and the bell, from the shell. */
  sync: ReactNode;
  onMe: () => void;
  onSettings: () => void;
  onFood: () => void;
  onShopping: () => void;
  onPrep: () => void;
  onChanged: () => void;
}

export function TodayScreen({ db, version, sync, onMe, onSettings, onFood, onShopping, onPrep, onChanged }: TodayProps) {
  const now = today();
  const [first, setFirst] = useState<string>(now);
  const [view, setViewState] = useState<View>(() => remembered ?? viewFor("day", now, now));
  const setView = (v: View) => setViewState((remembered = v));
  const [data, setData] = useState<Loaded | null>(null);
  const [who, setWho] = useState<{ name: string | null; photo: string | null }>({ name: null, photo: null });
  const [picking, setPicking] = useState(false);
  const begin = useRef(newestOnly()).current;

  useEffect(() => {
    void db
      .all<{ d: string | null }>("SELECT MIN(local_day) AS d FROM food_entries WHERE deleted_at IS NULL")
      .then(([r]) => setFirst(r?.d && r.d < now ? r.d : now));
    void loadIdentity(db).then(setWho);
  }, [db, version, now]);

  const load = useCallback(async () => {
    const isNewest = begin();
    const day = view.period === "day";
    const span = day ? "day" : view.period === "7" ? "week" : "month";
    const [d, usual, food, drinks, note, next, lists, snaps] = await Promise.all([
      loadDashboardRange(db, span, view.from, view.to, today()),
      day ? loadDashboardRange(db, "month", addDays(view.from, -28), addDays(view.from, -1), today()) : Promise.resolve(null),
      day ? dayFood(db, view.from) : Promise.resolve([]),
      day ? listDrinks(db, view.from, view.from) : Promise.resolve([]),
      day ? getDayNote(db, view.from) : Promise.resolve(null),
      day && view.from === today() ? nextUp(db, timeZone()) : Promise.resolve(null),
      day && view.from === today() ? listLists(db) : Promise.resolve([]),
      day ? daySnapshots(db, view.from) : Promise.resolve([]),
    ]);
    if (isNewest()) setData({ d, usual, food, drinks, note, next, list: lists.find((l) => l.open > 0) ?? null, snaps });
  }, [db, view, begin]);

  useEffect(() => {
    void load();
  }, [load, version]);

  // Once per app run: when the first numbers are on screen (read by scripts/perf-device.mjs and preloadScreens).
  useEffect(() => {
    if (data && performance.getEntriesByName("even:dashboard-ready").length === 0) performance.mark("even:dashboard-ready");
  }, [data]);

  const changed = () => {
    onChanged();
    void load();
  };

  const isDay = view.period === "day";
  const canNext = view.to < now;
  const canBack = view.from > first;
  const label = isDay
    ? view.from === now
      ? "Today"
      : fmtShort(view.from)
    : view.period === "year"
      ? yearOf(view.from)
      : `${fmtDM(view.from)} – ${fmtDM(view.to > now ? now : view.to)}`;
  const firstName = who.name?.split(" ")[0];

  return (
    <div className="v-page v-wide">
      <header className="v-pagebar">
        <div className="v-head">
          <button type="button" className="v-avatar" aria-label="Your weight and activities" onClick={onMe}>
            {who.photo ? <img src={who.photo} alt="" /> : <span aria-hidden>{(firstName ?? "?").slice(0, 1).toUpperCase()}</span>}
          </button>
          <Title>{firstName ? `Hi, ${firstName}` : "Hi"}</Title>
          {sync}
          <button type="button" className="v-icon-btn" aria-label="Settings" onClick={onSettings} style={{ marginRight: -10 }}>
            {Svg.gear}
          </button>
        </div>
        <Seg label="Period" items={PERIODS} value={view.period} onChange={(p) => setView(viewFor(p, now, first))} />
        <div className="v-datebar">
          <button type="button" className="v-icon-btn" aria-label="Back" disabled={!canBack} onClick={() => setView(shiftView(view, -1, first))}>
            {Svg.back}
          </button>
          <button type="button" className="v-date" aria-label={`${label}, choose dates`} onClick={() => setPicking(true)}>
            {Svg.cal}
            {label}
          </button>
          <button type="button" className="v-icon-btn" aria-label="Next" disabled={!canNext} onClick={() => setView(shiftView(view, 1, first))}>
            {Svg.next}
          </button>
        </div>
      </header>
      {!data ? (
        <p className="v-empty" aria-busy="true">
          Loading
        </p>
      ) : isDay ? (
        <DayView db={db} day={view.from} isToday={view.from === now} data={data} onFood={onFood} onShopping={onShopping} onPrep={onPrep} onChanged={changed} />
      ) : view.period === "year" ? (
        <YearView d={data.d} />
      ) : (
        <RangeView d={data.d} weeks={view.period === "28"} onDay={(day) => setView(viewFor("day", day, first))} />
      )}
      {picking && (
        <RangeSheet
          min={first}
          max={now}
          today={now}
          start={view.from}
          onClose={() => setPicking(false)}
          onDay={(d) => {
            setPicking(false);
            setView(viewFor("day", d, first));
          }}
          onRange={(from, to) => {
            setPicking(false);
            const n = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
            setView({ period: n > 7 ? "28" : "7", from, to });
          }}
        />
      )}
    </div>
  );
}

// ---- The day ----

const R = 75;
const C = 2 * Math.PI * R;

export function Ring({ food, drinks, target, label }: { food: number; drinks: number; target: number | null; label: string }) {
  const eaten = food + drinks;
  const scale = target && target > 0 ? Math.max(target, eaten) : eaten || 1;
  const fa = (food / scale) * C;
  const da = (drinks / scale) * C;
  const big = target ? Math.abs(target - eaten) : eaten;
  const unit = target ? (eaten > target ? "kcal over" : "kcal left") : "kcal eaten";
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

export function Macros({ rows }: { rows: { name: string; v: number | null; goal: number | null }[] }) {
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
                {m.goal ? <small> / {int(m.goal)}</small> : <small> g</small>}
              </b>
            </div>
            <div className="v-bar">
              <div className={m.goal && m.v !== null && m.v > m.goal ? "v-over" : undefined} style={{ width: `${w}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DayView({
  db,
  day,
  isToday,
  data,
  onFood,
  onShopping,
  onPrep,
  onChanged,
}: {
  db: SqlDriver;
  day: string;
  isToday: boolean;
  data: Loaded;
  onFood: () => void;
  onShopping: () => void;
  onPrep: () => void;
  onChanged: () => void;
}) {
  const say = useSay();
  const { d } = data;
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const drinkK = data.drinks.reduce((s, x) => s + x.kcal, 0);
  const foodK = data.food.reduce((s, f) => s + (f.calories ?? 0), 0);
  const t = d.targets;
  const entries = [
    ...data.food.map((f) => ({
      id: f.id,
      at: f.eatenAtMs,
      name: f.name,
      k: f.calories,
      macros: [f.proteinG, f.carbsG, f.fatG].some((x) => x !== null)
        ? `Protein ${int(f.proteinG ?? 0)} g · Carbs ${int(f.carbsG ?? 0)} g · Fat ${int(f.fatG ?? 0)} g`
        : "",
      note: f.notes ?? "",
    })),
    ...data.drinks.map((x) => ({ id: x.id, at: x.drunkAtMs, name: x.name, k: x.kcal as number | null, macros: "", note: x.notes ?? "" })),
  ].sort((a, b) => b.at - a.at);
  const latest = entries[0];
  const cards = todayCards({ isToday, note: data.note, list: data.list, next: data.next });
  const askFeel = cards.feel;

  return (
    <div className="v-cols">
      <div className="v-col">
        <section aria-label="Food" className="v-section">
          <div className="v-ring-row">
            <Ring food={foodK} drinks={drinkK} target={t.kcal} label={`${int(foodK + drinkK)} kcal eaten${t.kcal ? ` of ${int(t.kcal)}` : ""}`} />
            <Macros
              rows={[
                { name: "Calories", v: foodK + drinkK, goal: t.kcal },
                { name: "Protein", v: d.protein.total, goal: t.protein },
                { name: "Carbs", v: d.carbs.total, goal: t.carbs },
                { name: "Fat", v: d.fat.total, goal: t.fat },
              ]}
            />
          </div>
          <div className="v-legend">
            <span>
              <i className="v-key" style={{ background: "var(--v-food)" }} />
              Food {int(foodK)}
            </span>
            <span>
              <i className="v-key" style={{ background: "var(--v-drink)" }} />
              Drinks {int(drinkK)}
            </span>
          </div>
          {cards.next && data.next && (
            <section
              aria-label={data.next.meal === "lunch" ? "Lunch" : "Tonight"}
              className="v-card"
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 8px 8px 12px" }}
            >
              <span className="v-swatch" aria-hidden />
              <button type="button" className="v-link" style={{ flex: 1, minWidth: 0, textAlign: "left", color: "var(--v-ink)" }} onClick={onPrep}>
                <b style={{ display: "block" }}>{data.next.name}</b>
                <span className="v-muted v-small" style={{ fontWeight: 400 }}>
                  {data.next.meal === "lunch" ? "Lunch" : "Tonight"}
                  {data.next.kcal !== null ? `, ${int(data.next.kcal)} kcal` : ""}
                </span>
              </button>
              <button
                type="button"
                className="v-btn v-small-btn"
                onClick={async () => {
                  const id = await addMove(db, { batchId: data.next!.batchId, kind: "eat", portions: 1, timeZone: timeZone() });
                  onChanged();
                  say("Logged", async () => {
                    await undoMove(db, id);
                    onChanged();
                  });
                }}
              >
                I ate it
              </button>
            </section>
          )}
          {latest ? (
            <>
              <button
                type="button"
                className="v-row-btn"
                style={{ background: "var(--v-soft)", border: 0, minHeight: 44, marginBottom: 0 }}
                aria-expanded={open}
                onClick={() => setOpen(!open)}
              >
                <span className="v-grow">
                  <span className="v-muted">Latest</span> {latest.name}
                </span>
                <b style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {entries.length === 1 ? "1 entry" : `${entries.length} entries`}
                  <span style={{ display: "inline-flex", transform: open ? "rotate(180deg)" : undefined }}>{Svg.down}</span>
                </b>
              </button>
              {open && (
                <ul className="v-list" style={{ marginTop: 6 }}>
                  {entries.map((e) => (
                    <li key={e.id}>
                      <button type="button" className="v-list-btn" aria-expanded={picked === e.id} onClick={() => setPicked(picked === e.id ? null : e.id)}>
                        <span className="v-muted v-small">{fmtTime(e.at)}</span>
                        <span>{e.name}</span>
                        <b>{e.k === null ? "–" : int(e.k)}</b>
                      </button>
                      {picked === e.id && (
                        <div className="v-muted v-small" style={{ padding: "0 0 6px 52px", lineHeight: 1.4 }}>
                          {e.macros && <div>{e.macros}</div>}
                          {e.note && <div>{e.note}</div>}
                          <button type="button" className="v-link" onClick={onFood}>
                            Change it in Food
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <button type="button" className="v-row-btn" onClick={onFood}>
              <span className="v-grow v-muted">Nothing logged{isToday ? " yet" : ""}</span>
              <b>Add</b>
            </button>
          )}
          <div style={{ height: 12 }} />
          {askFeel && <HowAreYou db={db} day={day} note={data.note} onChanged={onChanged} />}
          {cards.shopping && data.list && (
            <button type="button" className="v-row-btn" onClick={onShopping}>
              <span className="v-grow">
                <b>Shopping</b> {data.list.name}
              </span>
              <span className="v-muted">{data.list.open} to buy</span>
              <span className="v-chev">{Svg.chev}</span>
            </button>
          )}
        </section>
      </div>
      <div className="v-col">
        <Balance d={d} day={day} isToday={isToday} food={data.food} drinks={data.drinks} snaps={data.snaps} />
        <Lines d={d} usual={data.usual} />
      </div>
    </div>
  );
}

/** Mood and energy, 1 to 5: saved at the second tap; the block goes once both are in. */
function HowAreYou({ db, day, note, onChanged }: { db: SqlDriver; day: string; note: DayNote | null; onChanged: () => void }) {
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

function Balance({
  d,
  day,
  isToday,
  food,
  drinks,
  snaps,
}: {
  d: Dashboard;
  day: string;
  isToday: boolean;
  food: FoodEntry[];
  drinks: DrinkEntry[];
  snaps: EnergySnapshot[];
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
  // Burned so far, as each sync left it, when there are snapshots; otherwise spread evenly.
  const burnedPts: [number, number][] =
    snaps.length > 0
      ? [[0, 0], ...snaps.filter((s) => s.totalKcal !== null).map((s) => [Math.round((s.atMs - startMs) / 60_000), s.totalKcal!] as [number, number])]
      : pts.filter((p) => p.burned !== null).map((p) => [p.minute, p.burned!]);
  const endMin = pts[pts.length - 1]?.minute ?? 1440;
  const lastBurn = burnedPts[burnedPts.length - 1];
  const estimate = isToday && lastBurn && lastBurn[0] > 60 ? (lastBurn[1] * 1440) / lastBurn[0] : null;
  const target = d.targets.kcal;
  const top = Math.max(1, eatenK, burnedK ?? 0, estimate ?? 0, target ?? 0) * 1.08;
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
  const bal = burnedK !== null ? eatenK - burnedK : null;
  return (
    <section aria-label="Eaten and burned" className="v-section">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <b style={{ fontSize: 18 }}>{bal === null ? "No burn yet" : `${int(Math.abs(bal))} kcal ${bal > 0 ? "over" : "under"}`}</b>
        <span className="v-muted v-small">{isToday ? "so far" : "that day"}</span>
      </div>
      <div className="v-legend" style={{ margin: "6px 0" }}>
        <span>
          <i className="v-key" style={{ background: "var(--v-food)" }} />
          Eaten {int(eatenK)}
        </span>
        <span>
          <i className="v-key" style={{ background: "var(--v-ink)" }} />
          Burned {burnedK === null ? "–" : int(burnedK)}
        </span>
        {target && (
          <span>
            <i className="v-key" style={{ background: "var(--v-blue)" }} />
            Target {int(target)}
          </span>
        )}
      </div>
      <Chart w={W} h={H + 16} label={`Eaten ${int(eatenK)} kcal, burned ${burnedK === null ? "unknown" : int(burnedK)} kcal`}>
        {gap && <path d={gap} fill="var(--v-soft)" />}
        {target && <line x1="0" x2={W} y1={y(target)} y2={y(target)} stroke="var(--v-blue)" strokeWidth="1.5" />}
        {burnPath && <path d={burnPath} fill="none" stroke="var(--v-ink)" strokeWidth="2" />}
        {estimate !== null && lastBurn && (
          <line x1={x(lastBurn[0])} y1={y(lastBurn[1])} x2={W} y2={y(estimate)} stroke="var(--v-ink)" strokeWidth="1.5" strokeDasharray="4 4" />
        )}
        <path d={eatenPath} fill="none" stroke="var(--v-food)" strokeWidth="2.5" />
        {["00", "06", "12", "18", "24"].map((h, i) => (
          <text key={h} x={(i * W) / 4} y={H + 13} fontSize="10" fill="var(--v-muted)" textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}>
            {h}
          </text>
        ))}
      </Chart>
    </section>
  );
}

// ---- The four lines ----

const hm = (s: number) => {
  const m = Math.round(s / 60);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
};

/** Where a value sits against the owner's last 4 weeks: the band is the middle half of those days. */
export function rangeTrack(v: number, past: number[]): { p: number; q1: number; q3: number } | null {
  const xs = past.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (xs.length < 4) return null;
  const lo = Math.min(xs[0], v);
  const hi = Math.max(xs[xs.length - 1], v);
  const span = hi - lo || 1;
  const at = (q: number) => xs[Math.min(xs.length - 1, Math.floor(q * (xs.length - 1)))];
  const pos = (n: number) => ((n - lo) / span) * 100;
  return { p: pos(v), q1: pos(at(0.25)), q3: pos(at(0.75)) };
}

function Lines({ d, usual }: { d: Dashboard; usual: Dashboard | null }) {
  const past = (k: "steps" | "sleep" | "bodyBatteryHigh" | "restingHr") =>
    !usual
      ? []
      : k === "steps"
        ? usual.days.map((x) => x.steps).filter((n): n is number => n !== null)
        : usual.body[k].trend.filter((n): n is number => n !== null);
  const rows: { name: string; v: number | null; text: string; k: "steps" | "sleep" | "bodyBatteryHigh" | "restingHr" }[] = [
    { name: "Steps", k: "steps", v: d.steps.total, text: d.steps.total === null ? "–" : int(d.steps.total) },
    { name: "Sleep", k: "sleep", v: d.body.sleep.total, text: d.body.sleep.total === null ? "–" : hm(d.body.sleep.total) },
    {
      name: "Body Battery",
      k: "bodyBatteryHigh",
      v: d.body.bodyBatteryHigh.total,
      text: d.body.bodyBatteryHigh.total === null ? "–" : int(d.body.bodyBatteryHigh.total),
    },
    { name: "Resting HR", k: "restingHr", v: d.body.restingHr.total, text: d.body.restingHr.total === null ? "–" : `${int(d.body.restingHr.total)} bpm` },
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
      <p className="v-muted v-small" style={{ margin: "4px 0 0" }}>
        Grey: your range, last 4 weeks.
      </p>
    </section>
  );
}

// ---- 7 days, 4 weeks ----

function RangeView({ d, weeks, onDay }: { d: Dashboard; weeks: boolean; onDay: (day: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const days = d.days;
  const groups: { key: string; label: string; days: typeof days }[] = [];
  if (weeks) {
    for (let i = 0; i < days.length; i += 7) {
      const g = days.slice(i, i + 7);
      if (g.length) groups.push({ key: g[0].day, label: `${fmtDM(g[0].day)}`, days: g });
    }
  } else for (const x of [...days].reverse()) groups.push({ key: x.day, label: `${fmtWeekday(x.day)} ${Number(x.day.slice(8))}`, days: [x] });
  const avg = (xs: (number | null)[]) => {
    const h = xs.filter((n): n is number => n !== null);
    return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null;
  };
  const top = Math.max(1, ...days.map((x) => Math.max(x.eatenKcal ?? 0, x.burnedKcal ?? 0)), d.targets.kcal ?? 0);
  return (
    <div className="v-cols">
      <div className="v-col">
        <section className="v-section" aria-label="Averages">
          <div style={{ display: "flex", gap: 16, alignItems: "baseline" }}>
            <span className="v-big">{d.eaten.avg === null ? "–" : int(d.eaten.avg)}</span>
            <span>kcal a day</span>
          </div>
          <div className="v-legend">
            <span>
              <i className="v-key" style={{ background: "var(--v-food)" }} />
              Eaten
            </span>
            <span>
              <i className="v-key" style={{ background: "var(--v-blue)" }} />
              Burned {d.burned.avg === null ? "–" : int(d.burned.avg)}
            </span>
            {d.targets.kcal && <span>Target {int(d.targets.kcal)}</span>}
          </div>
        </section>
        <section className="v-rows" aria-label={weeks ? "Weeks" : "Days"}>
          {(weeks ? [...groups].reverse() : groups).map((g) => {
            const e = avg(g.days.map((x) => x.eatenKcal));
            const b = avg(g.days.map((x) => x.burnedKcal));
            const isOpen = open === g.key;
            return (
              <div key={g.key}>
                <button type="button" aria-expanded={weeks ? isOpen : undefined} onClick={() => (weeks ? setOpen(isOpen ? null : g.key) : onDay(g.key))}>
                  <span className="v-small">{weeks ? `Week of ${g.label}` : g.label}</span>
                  <span className="v-meter" aria-hidden>
                    <i style={{ width: `${((e ?? 0) / top) * 100}%` }} />
                    {b !== null && <em style={{ left: `${(b / top) * 100}%` }} />}
                  </span>
                  <b className="v-num">{e === null ? "–" : int(e)}</b>
                  <span className="v-chev">{Svg.chev}</span>
                </button>
                {weeks && isOpen && (
                  <div className="v-tiles" style={{ paddingTop: 4, paddingBottom: 10 }}>
                    <Tile label="Eaten a day" v={e === null ? "–" : `${int(e)} kcal`} />
                    <Tile label="Burned a day" v={b === null ? "–" : `${int(b)} kcal`} />
                    <Tile
                      label="Protein a day"
                      v={(() => {
                        const p = avg(g.days.map((x) => x.proteinG));
                        return p === null ? "–" : `${int(p)} g`;
                      })()}
                    />
                    <Tile
                      label="Steps a day"
                      v={(() => {
                        const p = avg(g.days.map((x) => x.steps));
                        return p === null ? "–" : int(p);
                      })()}
                    />
                    {g.days.map((x) => (
                      <button key={x.day} type="button" className="v-tile" onClick={() => onDay(x.day)}>
                        <span>{fmtShort(x.day)}</span>
                        <b>{x.eatenKcal === null ? "–" : int(x.eatenKcal)}</b>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>
      <div className="v-col">
        <Lines d={d} usual={null} />
      </div>
    </div>
  );
}

const Tile = ({ label, v }: { label: string; v: string }) => (
  <div className="v-tile">
    <span>{label}</span>
    <b>{v}</b>
  </div>
);

// ---- Year ----

function YearView({ d }: { d: Dashboard }) {
  const w = d.journal.weight;
  return (
    <div className="v-tiles">
      <Tile label="Eaten a day" v={d.eaten.avg === null ? "–" : `${int(d.eaten.avg)} kcal`} />
      <Tile label="Burned a day" v={d.burned.avg === null ? "–" : `${int(d.burned.avg)} kcal`} />
      <Tile label="Days logged" v={String(d.eaten.daysWithData)} />
      <Tile label="Protein a day" v={d.protein.avg === null ? "–" : `${int(d.protein.avg)} g`} />
      <Tile label="Steps a day" v={d.steps.avg === null ? "–" : int(d.steps.avg)} />
      <Tile label="Sleep a night" v={d.body.sleep.avg === null ? "–" : hm(d.body.sleep.avg)} />
      <Tile label="Drinks, kcal" v={d.drinks.total === null ? "–" : int(d.drinks.total)} />
      <Tile label="Weight now" v={w ? `${w.kg.toFixed(1)} kg` : "–"} />
    </div>
  );
}
