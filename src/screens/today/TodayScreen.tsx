import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { addDays, localDayStart } from "../../core/tz";
import { newestOnly } from "../../core/newest";
import type { SqlDriver } from "../../db/driver";
import { loadDashboardRange, type DashDay, type Dashboard } from "../../domain/dashboard/dashboard";
import { nextUp, todayCards, type NextUp } from "../../domain/dashboard/today";
import { intradayEnergy } from "../../domain/dashboard/intraday";
import { dayFood, type FoodEntry } from "../../domain/food/food";
import { listDrinks, type DrinkEntry } from "../../domain/alcohol/alcohol";
import { getDayNote, saveDayNote, SCALE, type DayNote } from "../../domain/journal/entries";
import { addMove, undoMove } from "../../domain/mealprep/mealPrep";
import { listLists, type ShoppingList } from "../../domain/mealprep/lists";
import { daySnapshots, type EnergySnapshot } from "../../domain/energy/snapshots";
import { loadIdentity } from "../../domain/settings/profile";
import { loadTargets } from "../../domain/me/targets";
import { loadYearSummary, type YearSummary } from "../../domain/dashboard/year";
import { timeZone, today } from "../../ui/common";
import { Chart, Title, fmtDay, fmtSpan, fmtDM, fmtShort, fmtWeekday, fmtTime, int, RangeSheet, Seg, Svg, useSay } from "../../ui/kit";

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
  /** Drinks over the 7 days up to the day shown, and the weekly limit (canvas: Drinks/wk). */
  weekDrinks: number | null;
  /** Drinks from 6 days before the first day shown to the last: each day's week of drinks. */
  rangeDrinks: DrinkEntry[];
  drinksGoal: number | null;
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
  /** The Even account's name, used when Profile has none. */
  accountName?: string | null;
  onPrep: () => void;
  onChanged: () => void;
}

export function TodayScreen({ db, version, sync, accountName, onMe, onSettings, onFood, onShopping, onPrep, onChanged }: TodayProps) {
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
    const [d, usual, food, drinks, note, next, lists, snaps, wk, goals] = await Promise.all([
      loadDashboardRange(db, span, view.from, view.to, today()),
      loadDashboardRange(db, "month", addDays(view.from, -28), addDays(view.from, -1), today()),
      day ? dayFood(db, view.from) : Promise.resolve([]),
      day ? listDrinks(db, view.from, view.from) : Promise.resolve([]),
      day ? getDayNote(db, view.from) : Promise.resolve(null),
      day && view.from === today() ? nextUp(db, timeZone()) : Promise.resolve(null),
      day && view.from === today() ? listLists(db) : Promise.resolve([]),
      day ? daySnapshots(db, view.from) : Promise.resolve([]),
      listDrinks(db, addDays(view.from, -6), view.to),
      loadTargets(db, view.from),
    ]);
    if (isNewest())
      setData({
        d,
        usual,
        food,
        drinks,
        note,
        next,
        list: lists.find((l) => l.open > 0) ?? null,
        snaps,
        weekDrinks: day ? wk.length : null,
        rangeDrinks: wk,
        drinksGoal: goals.drinks,
      });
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
    ? fmtDay(view.from)
    : view.period === "year"
      ? `${yearOf(view.from)}${view.from.endsWith("-01-01") ? "" : `, from ${fmtDM(view.from)}`}`
      : fmtSpan(view.from, view.to > now ? now : view.to);
  const firstName = (who.name ?? accountName ?? null)?.split(" ")[0];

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
        <Seg
          label="Period"
          items={PERIODS.map((p) => (p.id === "day" && view.period === "day" && view.from !== now ? { ...p, label: "Day" } : p))}
          value={view.period}
          // 7 days and 4 weeks are the full days before today, as the canvas has them ("16–22 Dec").
          onChange={(p) => setView(viewFor(p, p === "7" || p === "28" ? addDays(now, -1) : now, first))}
        />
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
        <YearView d={data.d} db={db} from={view.from} to={view.to} onDay={(day) => setView(viewFor("day", day, first))} />
      ) : (
        <RangeView
          d={data.d}
          usual={data.usual}
          drinks={data.rangeDrinks}
          drinksGoal={data.drinksGoal}
          weeks={view.period === "28"}
          onDay={(day) => setView(viewFor("day", day, first))}
        />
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
                { name: "Protein", v: d.protein.total, goal: t.protein },
                { name: "Carbs", v: d.carbs.total, goal: t.carbs },
                { name: "Fat", v: d.fat.total, goal: t.fat },
                { name: "Drinks/wk", v: data.weekDrinks, goal: data.drinksGoal, unit: "" },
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
                  <span className="v-muted">Latest</span> {latest.name}, {fmtTime(latest.at)}
                </span>
                <b style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {open ? "Hide" : entries.length === 1 ? "1 entry" : `${entries.length} entries`}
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
  const bal = burnedK !== null ? eatenK - burnedK : null;
  // Sync points on the burned line: where each Garmin sync left it.
  const dots = snaps.length > 0 ? burnedPts.slice(1) : [];
  return (
    <section aria-label="Eaten and burned" className="v-section">
      <div className="v-bal-head">
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span className="v-bal-big">{bal === null ? "–" : signed(bal)}</span>
          <span className="v-muted" style={{ fontSize: 14 }}>
            balance
          </span>
        </div>
        <div style={{ display: "flex", gap: 16 }}>
          <div>
            <div className="v-bal-key">
              <i style={{ width: 9, height: 9, borderRadius: 2, background: "var(--v-food)" }} />
              Eaten
            </div>
            <div className="v-bal-num">{int(eatenK)}</div>
          </div>
          <div>
            <div className="v-bal-key">
              <i style={{ width: 12, height: 3, borderRadius: 2, background: "var(--v-blue)" }} />
              Burned
            </div>
            <div className="v-bal-num">{burnedK === null ? "–" : int(burnedK)}</div>
          </div>
        </div>
      </div>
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
        {dots.map(([m, k]) => (
          <circle key={m} cx={x(m)} cy={y(k)} r="4.5" fill="var(--v-blue)" stroke="var(--v-bg)" strokeWidth="2" />
        ))}
        {["00:00", "06:00", "12:00", "18:00", "24:00"].map((h, i) => (
          <text key={h} x={(i * W) / 4} y={H + 13} fontSize="11" fill="var(--v-muted)" textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}>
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
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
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

function Lines({ d, usual, avg = false }: { d: Dashboard; usual: Dashboard | null; avg?: boolean }) {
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

// ---- 7 days, 4 weeks ----

/** A balance with its sign, as the canvas writes it: −654, +458. */
const signed = (n: number) => `${n < 0 ? "−" : "+"}${int(Math.abs(n))}`;

function RangeView({
  d,
  usual,
  drinks,
  drinksGoal,
  weeks,
}: {
  d: Dashboard;
  usual: Dashboard | null;
  drinks: DrinkEntry[];
  drinksGoal: number | null;
  weeks: boolean;
  onDay: (day: string) => void;
}) {
  // What is picked (canvas, boards Week7 and Weeks4): in 7 days a day opens in place, with its ring
  // and its macros against the 7-day average; in 4 weeks a week opens as its seven days, and a day of
  // it can be picked too. A second tap on what is open closes it.
  const [pickW, setPickW] = useState<string | null>(null);
  const [pickD, setPickD] = useState<string | null>(null);
  const days = d.days;
  const mean = (xs: (number | null)[]) => {
    const h = xs.filter((n): n is number => n !== null);
    return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null;
  };
  const weekList = weeks
    ? Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7)).map((g) => ({
        key: g[0].day,
        label: fmtDM(g[0].day),
        long: `${fmtDM(g[0].day)} – ${fmtDM(g[g.length - 1].day)}`,
        days: g,
        e: mean(g.map((x) => x.eatenKcal)),
        b: mean(g.map((x) => x.burnedKcal)),
      }))
    : [];
  const dayRow = (x: DashDay) => ({
    key: x.day,
    label: `${fmtWeekday(x.day)} ${Number(x.day.slice(8))}`,
    long: fmtShort(x.day),
    days: [x],
    e: x.eatenKcal,
    b: x.burnedKcal,
  });
  const pw = weekList.find((w) => w.key === pickW) ?? null;
  const list = weeks ? (pw ? pw.days : []) : days;
  const pd = list.find((x) => x.day === pickD) ?? null;
  const all = weeks ? weekList : days.map(dayRow);
  const shown = pw ? [pw] : pd && !weeks ? [dayRow(pd)] : all;
  const top = Math.max(1, ...all.map((r) => Math.max(r.e ?? 0, r.b ?? 0))) * 1.02;
  const sel = pd ? dayRow(pd) : pw;
  const ei = sel ? sel.e : d.eaten.avg;
  const bo = sel ? sel.b : d.burned.avg;
  const target = d.targets.kcal;
  const toggle = (key: string) => {
    if (weeks) {
      setPickD(null);
      setPickW(pickW === key ? null : key);
    } else setPickD(pickD === key ? null : key);
  };
  return (
    <div className="v-cols">
      <div className="v-col">
        <section className="v-section" aria-label="Averages">
          <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
            <span className="v-big">{d.eaten.avg === null ? "–" : int(d.eaten.avg)}</span>
            <span style={{ fontSize: 16, fontWeight: 500 }}>kcal a day</span>
          </div>
          {target !== null && (
            <p className="v-muted" style={{ margin: "6px 0 0", fontSize: 14 }}>
              {days.filter((x) => x.eatenKcal !== null && x.eatenKcal <= target).length} of {days.length} days on target
            </p>
          )}
          {!weeks && !pd && (
            <div className="v-avg-macros">
              {[
                { name: "Protein", v: d.protein.avg, goal: d.targets.protein },
                { name: "Carbs", v: d.carbs.avg, goal: d.targets.carbs },
                { name: "Fat", v: d.fat.avg, goal: d.targets.fat },
              ].map((m) => (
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
          )}
        </section>
        <section className="v-section" aria-label="Eaten and burned">
          <div className="v-bal-head">
            <div style={{ display: "flex", gap: 18 }}>
              <div>
                <div className="v-bal-key">
                  <i style={{ width: 9, height: 9, borderRadius: 2, background: "var(--v-food)" }} />
                  Eaten
                </div>
                <div className="v-bal-num">{ei === null ? "–" : int(ei)}</div>
              </div>
              <div>
                <div className="v-bal-key">
                  <i style={{ width: 12, height: 3, borderRadius: 2, background: "var(--v-blue)" }} />
                  Burned
                </div>
                <div className="v-bal-num">{bo === null ? "–" : int(bo)}</div>
              </div>
              <div>
                <div className="v-bal-key">Balance</div>
                <div className="v-bal-num">{ei === null || bo === null ? "–" : signed(ei - bo)}</div>
              </div>
            </div>
            <div style={{ fontSize: 13, fontWeight: 600, paddingBottom: 3 }}>{sel ? sel.long : "Daily average"}</div>
          </div>
          <div className="v-rows" role="list" aria-label={weeks ? "Weeks" : "Days"}>
            {shown.map((r) => {
              const on = r === pw || (!weeks && pd?.day === r.key);
              return (
                <button
                  key={r.key}
                  type="button"
                  className={`${weeks && !on ? "v-week" : ""}${on ? " v-on" : ""}`}
                  aria-pressed={on}
                  aria-label={`${r.long}: eaten ${r.e === null ? "nothing logged" : int(r.e)}, burned ${r.b === null ? "unknown" : int(r.b)}${on ? ", tap to go back" : ""}`}
                  onClick={() => toggle(r.key)}
                >
                  <span>{r.label}</span>
                  <span className="v-balbar" aria-hidden>
                    {r.b !== null && <span className="v-balbar-burn" style={{ width: `${(r.b / top) * 100}%` }} />}
                    <span className="v-balbar-eat" style={{ width: `${((r.e ?? 0) / top) * 100}%` }} />
                    {r.b !== null && <span className="v-balbar-tick" style={{ left: `${(r.b / top) * 100}%` }} />}
                  </span>
                  <b className="v-num">{r.e === null || r.b === null ? "–" : signed(r.e - r.b)}</b>
                  {weeks && !on && <span className="v-chev">{Svg.chev}</span>}
                </button>
              );
            })}
          </div>
          {!weeks && pd && (
            <DayOpen x={pd} d={d} drinks={drinks.filter((k) => k.localDay > addDays(pd.day, -7) && k.localDay <= pd.day).length} drinksGoal={drinksGoal} />
          )}
          {pw && (
            <div className="v-weekdays">
              {pw.days.map((x) => {
                const e = x.eatenKcal ?? 0;
                const b = x.burnedKcal;
                const under = b ? Math.min(1, e / b) * 70 : 0;
                const over = b ? Math.min(30, Math.max(0, e / b - 1) * 70) : 0;
                const on = pd?.day === x.day;
                return (
                  <div key={x.day}>
                    <div className="v-muted">{fmtWeekday(x.day)}</div>
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={`${fmtShort(x.day)}: eaten ${x.eatenKcal === null ? "nothing logged" : int(e)}, burned ${b === null ? "unknown" : int(b)}`}
                      onClick={() => setPickD(on ? null : x.day)}
                      className={on ? "v-on" : undefined}
                    >
                      <span className="v-wd-under" style={{ height: `${under}%` }} />
                      <span className="v-wd-over" style={{ height: `${over}%` }} />
                      {b !== null && <span className="v-wd-line" />}
                      <span className="v-wd-n">{Number(x.day.slice(8))}</span>
                    </button>
                    <b>{x.eatenKcal === null || b === null ? "–" : signed(e - b)}</b>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
      <div className="v-col">
        <Lines d={d} usual={usual} avg />
      </div>
    </div>
  );
}

/** A day opened in 7 days: its ring, and each macro beside the 7-day average (the grey tick). */
function DayOpen({ x, d, drinks, drinksGoal }: { x: DashDay; d: Dashboard; drinks: number; drinksGoal: number | null }) {
  const t = d.targets;
  const food = (x.eatenKcal ?? 0) - (x.drinkKcal ?? 0);
  const mac = [
    { name: "Protein", v: x.proteinG, a: d.protein.avg, goal: t.protein },
    { name: "Carbs", v: x.carbsG, a: d.carbs.avg, goal: t.carbs },
    { name: "Fat", v: x.fatG, a: d.fat.avg, goal: t.fat },
    { name: "Drinks/wk", v: drinks, a: null, goal: drinksGoal, unit: "" },
  ];
  return (
    <>
      <div className="v-ring-row" style={{ marginTop: 16 }}>
        <Ring food={food} drinks={x.drinkKcal ?? 0} target={t.kcal} label={`${int(x.eatenKcal ?? 0)} kcal eaten on ${fmtShort(x.day)}`} />
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          {mac.map((m) => {
            const top = Math.max(1, m.v ?? 0, m.a ?? 0, m.goal ?? 0) * 1.04;
            return (
              <div key={m.name}>
                <div className="v-macro-top">
                  <span className="v-muted">{m.name}</span>
                  <b>
                    {m.v === null ? "–" : int(m.v)}
                    {m.goal ? <small> / {int(m.goal)}</small> : <small> {"unit" in m ? m.unit : "g"}</small>}
                  </b>
                </div>
                {m.a !== null && (
                  <div className="v-muted" style={{ fontSize: 11 }}>
                    average {int(m.a)}
                  </div>
                )}
                <div className="v-avg-cmp">
                  <i style={{ width: `${((m.v ?? 0) / top) * 100}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="v-legend">
        <span>
          <i className="v-key" style={{ background: "var(--v-food)" }} />
          Food {int(food)}
        </span>
        <span>
          <i className="v-key" style={{ background: "var(--v-drink)" }} />
          Drinks {int(x.drinkKcal ?? 0)}
        </span>
      </div>
    </>
  );
}

// ---- Year ----

function YearView({ d, db, from, to, onDay }: { d: Dashboard; db: SqlDriver; from: string; to: string; onDay: (day: string) => void }) {
  const [y, setY] = useState<YearSummary | null>(null);
  useEffect(() => {
    const end = to > today() ? today() : to;
    void loadYearSummary(
      db,
      d.days.filter((x) => x.day >= from && x.day <= end),
      { from, to: end, stepsGoal: d.targets.steps ?? 8000, kcalTarget: d.targets.kcal },
    ).then(setY);
  }, [db, d, from, to]);
  if (!y) return null;
  const dayName = (day: string) => fmtShort(day).replace(",", "");
  const tile = (t: string, v: string, x: string, day?: string) => ({ t, v, x, day });
  const tiles = [
    y.steps && tile("Steps", int(y.steps.total), `${int(y.steps.perDay)} a day`),
    y.streak && tile("Longest streak", `${y.streak.days} days`, `over ${int(y.streak.goal)} steps, to ${fmtDM(y.streak.to)}`, y.streak.to),
    y.running && tile("Running", `${int(y.running.km)} km`, `${y.running.runs} runs, longest ${y.running.longestKm.toFixed(1)}`, y.running.longestDay),
    y.mostSteps && tile("Most steps", int(y.mostSteps.value), dayName(y.mostSteps.day), y.mostSteps.day),
    y.highestDay && tile("Highest day", int(y.highestDay.value), dayName(y.highestDay.day), y.highestDay.day),
    y.onTarget && tile("On target", `${y.onTarget.days} days`, `of ${y.onTarget.of}`),
    tile("Drinks", int(y.drinks.count), `${y.drinks.daysWithout} days without`),
    y.mostEaten && tile("Most eaten", y.mostEaten.name, `${y.mostEaten.times} times`),
  ].filter((x): x is { t: string; v: string; x: string; day: string | undefined } => !!x);
  const w = y.weight;
  return (
    <div className="v-year">
      {w && (
        <div className="v-year-tile v-year-dark">
          <span>Weight</span>
          <b style={{ fontSize: 44 }}>{`${w.lastKg - w.firstKg < 0 ? "−" : "+"}${Math.abs(w.lastKg - w.firstKg).toFixed(1)} kg`}</b>
          <span>
            {w.firstKg.toFixed(1)} to {w.lastKg.toFixed(1)} since {fmtDM(w.since)}
          </span>
        </div>
      )}
      {tiles.map((g) => {
        const inner = (
          <>
            <span>{g.t}</span>
            <b style={{ fontSize: g.v.length > 11 ? 18 : 26 }}>{g.v}</b>
            <span>{g.x}</span>
          </>
        );
        return g.day ? (
          <button key={g.t} type="button" className="v-year-tile" aria-label={`${g.t}: ${g.v}, ${g.x}. Open that day`} onClick={() => onDay(g.day!)}>
            {inner}
          </button>
        ) : (
          <div key={g.t} className="v-year-tile">
            {inner}
          </div>
        );
      })}
    </div>
  );
}
