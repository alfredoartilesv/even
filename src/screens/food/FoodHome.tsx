import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, localDateTimeToMs } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import {
  dayFood,
  foodRange,
  deleteFood,
  getNutritionTargets,
  nutritionRange,
  restoreFood,
  updateFood,
  type DayTotals,
  type FoodEntry,
  type NutritionTargets,
} from "../../domain/food/food";
import { deleteDrink, listDrinks, restoreDrink, updateDrink, type DrinkEntry } from "../../domain/alcohol/alcohol";
import { timeZone, today } from "../../ui/common";
import {
  Title,
  fmtDay,
  fmtSpan,
  AutoNumber,
  LeaderLines,
  fmtWeekday,
  DateTimeSheet,
  fmtDM,
  fmtMonth,
  fmtTime,
  int,
  RangeSheet,
  Seg,
  Sheet,
  Svg,
  useSay,
} from "../../ui/kit";
import { useDesk, useWide } from "../../ui/wide";
import { loadTargets } from "../../domain/me/targets";
import { AddFood } from "./AddFood";
import { FoodHead, KIND_COLOR, TopFoods } from "./parts";
import { FoodWeekDesk, FoodWeeksDesk, FoodYearDesk } from "./FoodDesk";
import { drinkWeeks, MEAL_NAME, MEAL_ORDER, summarizeRange, type MealKind, type RangeItem } from "../../domain/food/rangeSummary";
import { searchLogged, type LoggedHit } from "../../domain/food/search";

/**
 * Food (2.0): the day's total against the target, then everything eaten and drunk stacked up to
 * it. A tap opens the entry: calories, protein, carbs and fat (a drink: calories and price) save
 * by themselves; its day and time open the shared calendar and clock; Change opens the rest.
 */

type FPeriod = "day" | "7" | "28" | "year";

type Item = { kind: "food"; e: FoodEntry } | { kind: "drink"; e: DrinkEntry };
const at = (i: Item) => (i.kind === "food" ? i.e.eatenAtMs : i.e.drunkAtMs);
const kcalOf = (i: Item) => (i.kind === "food" ? (i.e.calories ?? 0) : i.e.kcal);

export function FoodHome({ db, version, onChanged }: { db: SqlDriver; version: number; onChanged: () => void }) {
  const say = useSay();
  const now = today();
  const [period, setPeriod] = useState<FPeriod>("day");
  const [end, setEnd] = useState(now);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [days, setDays] = useState<DayTotals[]>([]);
  const [targets, setTargets] = useState<NutritionTargets | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  // On a computer the add panel sits beside the day, so the Add button would open what is already there.
  const wide = useWide(page);
  // On a computer in the web app, 7 days, 4 weeks and Year have their own layouts (web canvas, 24 Dec 2026).
  const desk = useDesk(page);
  const [searching, setSearching] = useState(false);
  // Drinks over the 7 days up to the day shown, against the weekly limit (the canvas's Drinks/wk).
  const [weekDrinks, setWeekDrinks] = useState<number | null>(null);
  const [rangeItems, setRangeItems] = useState<RangeItem[]>([]);
  const [drinksGoal, setDrinksGoal] = useState<number | null>(null);
  const [local, setLocal] = useState(0);
  const n = period === "7" ? 7 : 28;
  // Year is the calendar year of the day shown, up to yesterday (the canvas's board FoodYear).
  const yesterday = addDays(now, -1);
  const yearFrom = `${end.slice(0, 4)}-01-01`;
  const from = range?.from ?? (period === "day" ? end : period === "year" ? yearFrom : addDays(end, -(n - 1)));
  const to = range?.to ?? (period === "year" ? (end.slice(0, 4) === yesterday.slice(0, 4) ? yesterday : `${end.slice(0, 4)}-12-31`) : end);

  const load = useCallback(async () => {
    const [f, d, t, r] = await Promise.all([
      period === "day" ? dayFood(db, from) : Promise.resolve([]),
      listDrinks(db, from, to),
      getNutritionTargets(db),
      period === "day" ? Promise.resolve([]) : nutritionRange(db, from, to),
    ]);
    setItems(
      [...f.map((e): Item => ({ kind: "food", e })), ...(period === "day" ? d.map((e): Item => ({ kind: "drink", e })) : [])].sort((a, b) => at(a) - at(b)),
    );
    setTargets(t);
    setDays(r);
    if (period !== "day") {
      const fs = await foodRange(db, from, to);
      setRangeItems(
        [
          ...fs.map((e): RangeItem => ({
            id: e.id,
            kind: e.fromPrep ? "prep" : ((e.meal ?? "other") as MealKind),
            name: e.name,
            kcal: e.calories ?? 0,
            proteinG: e.proteinG,
            price: null,
            day: e.localDay,
            atMs: e.eatenAtMs,
          })),
          ...d.map((x): RangeItem => ({
            id: x.id,
            kind: "drink",
            name: x.name,
            kcal: x.kcal,
            proteinG: null,
            price: x.price,
            day: x.localDay,
            atMs: x.drunkAtMs,
          })),
        ].sort((p, q) => p.atMs - q.atMs),
      );
    }
    const [wk, goals] = await Promise.all([listDrinks(db, addDays(to, -6), to), loadTargets(db, to)]);
    setWeekDrinks(wk.length);
    setDrinksGoal(goals.drinks);
  }, [db, from, to, period]);
  useEffect(() => {
    void load();
  }, [load, version, local]);
  const changed = () => {
    setLocal((x) => x + 1);
    onChanged();
  };

  const total = items.reduce((s, i) => s + kcalOf(i), 0);
  const sum = (k: "proteinG" | "carbsG" | "fatG") => items.reduce((s, i) => s + (i.kind === "food" ? (i.e[k] ?? 0) : 0), 0);
  const target = targets?.calories ?? null;
  const step = (dir: 1 | -1) => {
    setRange(null);
    if (period === "year") {
      const y = Number(end.slice(0, 4)) + dir;
      setEnd(y >= Number(yesterday.slice(0, 4)) ? yesterday : `${y}-12-31`);
      return;
    }
    setEnd(addDays(end, (period === "day" ? 1 : n) * dir));
  };
  // A year starts on the first day anything was logged, so months before it neither show nor pull the averages down.
  const first = period === "year" && !range && rangeItems.length ? rangeItems.reduce((a, x) => (x.day < a ? x.day : a), rangeItems[0].day) : null;
  const shownDays = first ? days.filter((d) => d.day >= first) : days;
  const label = period === "day" ? fmtDay(from) : period === "year" && !range ? from.slice(0, 4) : fmtSpan(from, to);
  const toEntry = (d: string, id: string) => {
    setRange(null);
    setPeriod("day");
    setEnd(d);
    setOpen(id);
  };
  const openItem = items.find((i) => i.e.id === open) ?? null;
  const addTitle = `Add to ${period !== "day" || from === now ? "today" : `${fmtWeekday(from)} ${fmtDM(from)}`}`;
  const added = (text: string, undo: () => Promise<void>) => {
    setAdding(false);
    changed();
    say(text, async () => {
      await undo();
      changed();
    });
  };

  return (
    <div className="v-page v-wide" ref={page}>
      <header className="v-pagebar">
        <div className="v-head">
          <Title>Food</Title>
          <span style={{ display: "flex", alignItems: "center", gap: 2 }}>
            {!(wide && period === "day") && (
              <button type="button" className="v-text-btn" style={{ marginRight: 0 }} onClick={() => setAdding(true)}>
                Add
              </button>
            )}
            <button type="button" className="v-icon-btn" aria-label="Search what you logged" onClick={() => setSearching(true)}>
              {Svg.search}
            </button>
          </span>
        </div>
        <Seg
          label="Period"
          items={[
            { id: "day", label: "Day" },
            { id: "7", label: "7 days" },
            { id: "28", label: "4 weeks" },
            { id: "year", label: "Year" },
          ]}
          value={period}
          onChange={(p) => {
            setRange(null);
            setPeriod(p);
            if (p === "year") {
              setEnd(yesterday);
              return;
            }
            // Day, 7 days and 4 weeks end on today, so the current week is the 7 days up to now (the owner, 28 Dec);
            // coming from Year, which ends yesterday, they come back to today too.
            if (end === yesterday) setEnd(now);
          }}
        />
        <div className="v-datebar">
          <button type="button" className="v-icon-btn" aria-label="Back" onClick={() => step(-1)}>
            {Svg.back}
          </button>
          <button type="button" className="v-date" aria-label={`${label}, choose dates`} onClick={() => setPicking(true)}>
            {Svg.cal}
            {label}
          </button>
          <button
            type="button"
            className="v-icon-btn"
            aria-label="Next"
            disabled={to >= (period === "year" && !range ? yesterday : now)}
            onClick={() => step(1)}
          >
            {Svg.next}
          </button>
        </div>
      </header>
      {period === "day" ? (
        <div className="v-cols v-cols-side">
          <div className="v-col">
            <section aria-label="The day" className="v-section">
              <FoodHead
                total={total}
                target={target}
                macros={[
                  { name: "Protein", v: sum("proteinG"), goal: targets?.proteinG ?? null },
                  { name: "Carbs", v: sum("carbsG"), goal: targets?.carbsG ?? null },
                  { name: "Fat", v: sum("fatG"), goal: targets?.fatG ?? null },
                  { name: "Drinks/wk", v: weekDrinks, goal: drinksGoal, unit: "" },
                ]}
              />
            </section>
            {wide && (
              <section aria-label="Add" className="v-section">
                <h2 className="v-h2" style={{ margin: "0 0 4px" }}>
                  {addTitle}
                </h2>
                <AddFood key={local} db={db} day={from} onDone={added} />
              </section>
            )}
          </div>
          <div className="v-col">
            <section aria-label="Everything eaten, stacked up to the target" className="v-section">
              {items.length === 0 ? (
                <div className="v-empty">
                  <p style={{ margin: "0 0 12px" }}>
                    Nothing logged yet.
                    <br />
                    Tell Claude what you had.
                  </p>
                  <button type="button" className="v-btn-2" onClick={() => setAdding(true)}>
                    Add it yourself
                  </button>
                </div>
              ) : (
                <Stack items={items} target={target} onOpen={setOpen} />
              )}
            </section>
          </div>
        </div>
      ) : desk ? (
        period === "year" && !range ? (
          <FoodYearDesk days={shownDays} items={rangeItems} targets={targets} drinksGoal={drinksGoal} onEntry={toEntry} year={from.slice(0, 4)} />
        ) : period === "7" || days.length <= 10 ? (
          <FoodWeekDesk days={shownDays} items={rangeItems} targets={targets} drinksGoal={drinksGoal} onEntry={toEntry} />
        ) : (
          <FoodWeeksDesk days={shownDays} items={rangeItems} targets={targets} drinksGoal={drinksGoal} onEntry={toEntry} />
        )
      ) : (
        <RangeFood
          days={shownDays}
          targets={targets}
          drinksGoal={drinksGoal}
          items={rangeItems}
          weekly={period === "28" || period === "year" || days.length > 10}
          byMonth={period === "year" && !range}
          onMonth={(a, b) => {
            setPeriod("28");
            setRange({ from: a, to: b });
          }}
          onEntry={toEntry}
        />
      )}
      {openItem && (
        <EntrySheet
          key={openItem.e.id}
          db={db}
          item={openItem}
          onClose={() => setOpen(null)}
          onChanged={changed}
          onRemoved={(undo) => {
            setOpen(null);
            changed();
            say("Removed", undo);
          }}
          onSaved={(text, undo) =>
            say(text, async () => {
              await undo();
              changed();
            })
          }
        />
      )}
      {searching && (
        <SearchSheet
          db={db}
          onClose={() => setSearching(false)}
          onDay={(d, id) => {
            // The day opens on that entry (story A09).
            setSearching(false);
            toEntry(d, id);
          }}
        />
      )}
      {adding && (
        <Sheet title={addTitle} onClose={() => setAdding(false)}>
          <AddFood db={db} day={period === "day" ? from : now} onDone={added} />
        </Sheet>
      )}
      {picking && (
        <RangeSheet
          min="2000-01-01"
          max={now}
          today={now}
          start={from}
          onClose={() => setPicking(false)}
          onDay={(d) => {
            setPicking(false);
            setRange(null);
            setPeriod("day");
            setEnd(d);
          }}
          onRange={(a, b) => {
            setPicking(false);
            setPeriod("28");
            setRange({ from: a, to: b });
          }}
        />
      )}
    </div>
  );
}

function RangeFood({
  days,
  targets,
  drinksGoal,
  items,
  weekly,
  byMonth = false,
  onMonth,
  onEntry,
}: {
  days: DayTotals[];
  targets: NutritionTargets | null;
  drinksGoal: number | null;
  items: RangeItem[];
  weekly: boolean;
  /** Year: the rows are months, and a month tapped opens on its own. */
  byMonth?: boolean;
  onMonth?: (from: string, to: string) => void;
  onEntry: (day: string, id: string) => void;
}) {
  const dayList = days.map((d) => d.day);
  const s = summarizeRange(items, dayList, weekly, byMonth);
  const n = Math.max(1, days.length);
  const avg = (k: "proteinG" | "carbsG" | "fatG") => days.reduce((a, d) => a + (d[k] ?? 0), 0) / n;
  const target = targets?.calories ?? null;
  const drinkCount = items.filter((x) => x.kind === "drink").length;
  const mealTotal = Math.max(
    1,
    s.byMeal.reduce((a, m) => a + m.perDay, 0),
  );
  const wMax = Math.max(target ?? 0, ...s.weeks.map((w) => w.perDay), 1) * 1.04;
  // Room for the limit's mark too: a month's share of it can be past every month's count.
  const rowLimit = (nDays: number) => (drinksGoal === null ? null : weekly ? (drinksGoal * nDays) / 7 : null);
  const dMax = Math.max(6, ...s.drinks.map((x) => x.count), ...s.drinks.map((x) => rowLimit(x.days) ?? 0)) * 1.08;
  const spentAll = s.drinks.reduce((a, x) => a + x.spent, 0);
  // Year: a month tapped in Drinks opens its weeks under it, as a week opens its days on Today.
  const [drinkMonth, setDrinkMonth] = useState<string | null>(null);
  // The limit is a mark across the bar, as the calorie target is on the food rows (the owner, 25 Dec 2026: clearer than "Limit 10" in words).
  const bar = (count: number, inside: number, limit: number | null, max = dMax) => (
    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span className="v-drink-track">
        <span className="v-drink-bar" style={{ width: `${(count / max) * 100}%` }}>
          <span style={{ width: `${(inside / Math.max(1, count)) * 100}%` }} />
          <span style={{ flex: 1, background: "var(--v-drink)" }} />
        </span>
        {limit !== null && <em style={{ left: `${(limit / max) * 100}%` }} />}
      </span>
      <b>{count}</b>
    </span>
  );
  return (
    <div className="v-cols v-cols-side">
      <section aria-label="Averages" className="v-section v-col">
        <FoodHead
          total={s.perDay}
          drinks={s.drinksPerDay}
          target={target}
          macros={[
            { name: "Protein", v: avg("proteinG"), goal: targets?.proteinG ?? null },
            { name: "Carbs", v: avg("carbsG"), goal: targets?.carbsG ?? null },
            { name: "Fat", v: avg("fatG"), goal: targets?.fatG ?? null },
            { name: "Drinks/wk", v: (drinkCount / n) * 7, goal: drinksGoal, unit: "" },
          ]}
        />
      </section>
      <div className="v-col">
        {!weekly ? (
          <section aria-label="Where it comes from" className="v-section">
            <h2 className="v-h2" style={{ margin: "0 0 10px" }}>
              Calories a day by meal
            </h2>
            <div className="v-meal-bar" aria-hidden>
              {s.byMeal.map((m) => (
                <span key={m.kind} style={{ width: `${(m.perDay / mealTotal) * 100}%`, background: KIND_COLOR[m.kind] }} />
              ))}
            </div>
            <div className="v-meal-legend">
              {s.byMeal.map((m) => (
                <div key={m.kind}>
                  <i style={{ background: KIND_COLOR[m.kind] }} />
                  <span style={{ flex: 1 }}>{MEAL_NAME[m.kind]}</span>
                  <b>{int(m.perDay)}</b>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section aria-label={byMonth ? "Month by month" : "Week by week"} className="v-section">
            <div className="v-h-row">
              <h2 className="v-h2" style={{ margin: 0 }}>
                {byMonth ? "Month by month" : "Week by week"}
              </h2>
              <span className="v-muted v-small">Kcal a day</span>
            </div>
            {s.weeks.map((w) => {
              const body = (
                <>
                  <span>{byMonth ? fmtMonth(w.from.slice(0, 7)).slice(0, 3) : fmtDM(w.from)}</span>
                  <span className="v-week-bar">
                    <span style={{ width: `${(w.perDay / wMax) * 100}%` }}>
                      {w.byMeal.map((m) => (
                        <span key={m.kind} style={{ width: `${(m.perDay / Math.max(1, w.perDay)) * 100}%`, background: KIND_COLOR[m.kind] }} />
                      ))}
                    </span>
                    {target !== null && <em style={{ left: `${(target / wMax) * 100}%` }} />}
                  </span>
                  <b>{int(w.perDay)}</b>
                </>
              );
              // A month opens on its own (its weeks, its drinks); a week only showed what the row says.
              return byMonth && onMonth ? (
                <button
                  key={w.from}
                  type="button"
                  className="v-week-row v-week-btn"
                  aria-label={`${fmtMonth(w.from.slice(0, 7))}: ${int(w.perDay)} kcal a day`}
                  onClick={() => onMonth(w.from, w.to)}
                >
                  {body}
                  <span className="v-chev">{Svg.chev}</span>
                </button>
              ) : (
                <div key={w.from} className="v-week-row">
                  {body}
                </div>
              );
            })}
            <div className="v-week-legend">
              {MEAL_ORDER.filter((k) => k !== "other" && s.byMeal.some((m) => m.kind === k)).map((k) => (
                <span key={k}>
                  <i style={{ background: KIND_COLOR[k] }} />
                  {k === "prep" ? "Prep" : MEAL_NAME[k]}
                </span>
              ))}
              {target !== null && (
                <span>
                  <i style={{ width: 2, height: 12, borderRadius: 0, background: "var(--v-ink)" }} />
                  {int(target)}
                </span>
              )}
            </div>
          </section>
        )}
        <section aria-label="Drinks" className="v-section">
          <div className="v-h-row">
            <h2 className="v-h2" style={{ margin: 0 }}>
              {byMonth ? "Drinks a month" : weekly ? "Drinks a week" : "Days with drinks"}
            </h2>
            <span className="v-muted v-small">
              {weekly && drinksGoal !== null ? "" : drinksGoal !== null ? `Limit ${drinksGoal}. ` : ""}
              {spentAll > 0 ? "Spent" : ""}
            </span>
          </div>
          {s.drinks.map((x) => {
            // Within the limit in light, over it in dark; in 7 days the limit runs over the week, and a month gets its weeks' worth.
            const limit = drinksGoal === null ? Infinity : byMonth ? (drinksGoal * x.days) / 7 : drinksGoal;
            const before = s.drinks.filter((y) => y.from < x.from).reduce((t, y) => t + y.count, 0);
            const inside = weekly ? Math.min(x.count, limit) : Math.max(0, Math.min(x.count, limit - before));
            const label = byMonth ? fmtMonth(x.from.slice(0, 7)).slice(0, 3) : weekly ? fmtDM(x.from) : `${fmtWeekday(x.from)} ${Number(x.from.slice(8))}`;
            const money = <span style={{ textAlign: "right" }}>{x.spent > 0 ? `€${x.spent.toFixed(2)}` : ""}</span>;
            if (!byMonth)
              return (
                <div key={x.from} className="v-drink-row">
                  <span>{label}</span>
                  {bar(x.count, inside, rowLimit(x.days))}
                  {money}
                </div>
              );
            const isOpen = drinkMonth === x.from;
            const weeks = isOpen
              ? drinkWeeks(
                  items,
                  dayList.filter((d) => d >= x.from && d <= x.to),
                  drinksGoal,
                )
              : [];
            return (
              <div key={x.from}>
                <button
                  type="button"
                  className="v-drink-row v-drink-btn"
                  aria-expanded={isOpen}
                  aria-label={`${fmtMonth(x.from.slice(0, 7))}: ${x.count} drinks${isOpen ? ", tap to close its weeks" : ", tap for its weeks"}`}
                  onClick={() => setDrinkMonth(isOpen ? null : x.from)}
                >
                  <span>{label}</span>
                  {bar(x.count, inside, rowLimit(x.days))}
                  {money}
                </button>
                {isOpen && (
                  // Its weeks as Today opens a week's days: a column each, the limit as the line across (the owner, 25 Dec 2026).
                  <div className="v-drink-weeks">
                    <div className="v-weekdays v-wd-drinks" style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
                      {weeks.map((w) => {
                        const ref = w.limit ?? Math.max(1, ...weeks.map((y) => y.count));
                        const under = Math.min(1, w.count / Math.max(0.1, ref)) * 70;
                        const over = Math.min(30, Math.max(0, w.count / Math.max(0.1, ref) - 1) * 70);
                        return (
                          <div
                            key={w.from}
                            aria-label={`${fmtDM(w.from)} to ${fmtDM(w.to)}: ${w.count} drinks${w.over > 0 ? `, ${w.over} over the limit` : ""}`}
                          >
                            <div className="v-muted">
                              {Number(w.from.slice(8))}–{Number(w.to.slice(8))}
                            </div>
                            <div className="v-wd-col">
                              <span className="v-wd-under" style={{ height: `${under}%` }} />
                              <span className="v-wd-over" style={{ height: `${over}%` }} />
                              {w.limit !== null && <span className="v-wd-line" />}
                              <span className="v-wd-n">{w.count}</span>
                            </div>
                            <b className={w.over > 0 ? undefined : "v-muted"} style={{ fontWeight: w.over > 0 ? 700 : 500 }}>
                              {w.limit === null ? "" : w.over > 0 ? `+${w.over}` : "within"}
                            </b>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <p style={{ margin: "8px 0 0", fontSize: 14 }}>
            {s.daysWithout} days without, {int(s.drinkKcal)} kcal
          </p>
        </section>
        <TopFoods top={s.top} onEntry={onEntry} />
      </div>
    </div>
  );
}

const hhmm = (ms: number) => fmtTime(ms);

function EntrySheet({
  db,
  item,
  onClose,
  onChanged,
  onRemoved,
  onSaved,
}: {
  db: SqlDriver;
  item: Item;
  onClose: () => void;
  onChanged: () => void;
  onRemoved: (undo?: () => Promise<void>) => void;
  /** After a change: what was done, and how to put it back (stories A04, A11: "with Undo"). */
  onSaved: (text: string, undo: () => Promise<void>) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [when, setWhen] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState(item.e.name);
  const run = async (fn: () => Promise<void | { text: string; undo: () => Promise<void> }>) => {
    try {
      const done = await fn();
      setError(null);
      onChanged();
      if (done) onSaved(done.text, done.undo);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save it");
    }
  };
  const tz = timeZone();
  const food = item.kind === "food" ? item.e : null;
  const drink = item.kind === "drink" ? item.e : null;
  const putFood = (f: FoodEntry, atMs?: number) =>
    updateFood(db, f.id, {
      name: f.name,
      meal: f.meal,
      calories: f.calories,
      proteinG: f.proteinG,
      carbsG: f.carbsG,
      fatG: f.fatG,
      notes: f.notes,
      atMs,
      timeZone: tz,
    });
  const saveFood = (patch: Partial<FoodEntry> & { atMs?: number }) =>
    run(async () => {
      const before = food!;
      await putFood({ ...before, ...patch }, patch.atMs);
      return { text: patch.atMs !== undefined ? "Moved" : "Saved", undo: () => putFood(before, before.eatenAtMs) };
    });
  const putDrink = (d: DrinkEntry, atMs: number) =>
    updateDrink(db, d.id, {
      name: d.name,
      volumeMl: d.volumeMl,
      abvPercent: d.abvPercent,
      calories: d.kcal,
      price: d.price,
      atMs,
      timeZone: tz,
    });
  const saveDrink = (patch: Partial<DrinkEntry> & { atMs?: number }) =>
    run(async () => {
      const before = drink!;
      await putDrink({ ...before, ...patch }, patch.atMs ?? before.drunkAtMs);
      return { text: patch.atMs !== undefined ? "Moved" : "Saved", undo: () => putDrink(before, before.drunkAtMs) };
    });
  const atMs = food ? food.eatenAtMs : drink!.drunkAtMs;
  const day = food ? food.localDay : drink!.localDay;
  // "Sun 20 Dec, 20:00", as the canvas writes a moment.
  const whenText = `${fmtWeekday(day)} ${fmtDM(day)}, ${hhmm(atMs)}`;
  if (when)
    return (
      <DateTimeSheet
        title="When"
        day={day}
        time={hhmm(atMs)}
        min="2000-01-01"
        max={today()}
        today={today()}
        onClose={() => setWhen(false)}
        onSave={(d, t) => {
          setWhen(false);
          const ms = localDateTimeToMs(d, t, tz).ms;
          void (food ? saveFood({ atMs: ms }) : saveDrink({ atMs: ms }));
        }}
      />
    );
  return (
    <Sheet
      label={item.e.name}
      title={
        <span className="v-title-edit">
          <span>{item.e.name}</span>
          {/* Changing an entry is changing its name: a pencil beside it, not a button (the owner, 23 Dec 2026). */}
          <button type="button" className="v-icon-btn" aria-label={`Change the name of ${item.e.name}`} onClick={() => setNaming(true)}>
            {Svg.pencil}
          </button>
        </span>
      }
      onClose={onClose}
    >
      <div className="v-grid4">
        {food ? (
          <>
            <AutoNumber label="kcal" value={food.calories} max={10_000} onSave={(v) => void saveFood({ calories: v })} />
            <AutoNumber label="Protein" value={food.proteinG} max={1000} onSave={(v) => void saveFood({ proteinG: v })} />
            <AutoNumber label="Carbs" value={food.carbsG} max={1000} onSave={(v) => void saveFood({ carbsG: v })} />
            <AutoNumber label="Fat" value={food.fatG} max={1000} onSave={(v) => void saveFood({ fatG: v })} />
          </>
        ) : (
          <>
            <AutoNumber label="kcal" value={drink!.kcalEstimated ? null : drink!.kcal} max={5000} onSave={(v) => void saveDrink({ kcal: v as number })} />
            <AutoNumber label="€" value={drink!.price} max={10_000} onSave={(v) => void saveDrink({ price: v })} />
          </>
        )}
      </div>
      <button type="button" className="v-when" aria-label={`${whenText}, change the day or time`} onClick={() => setWhen(true)}>
        <span>{whenText}</span>
        {Svg.clock}
      </button>
      {item.e.notes && <p className="v-muted v-small">{item.e.notes}</p>}
      {naming && (
        <label className="v-field">
          Name
          <input
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name !== item.e.name && void (food ? saveFood({ name }) : saveDrink({ name }))}
          />
        </label>
      )}
      {error && (
        <p role="alert" style={{ color: "var(--v-danger)" }}>
          {error}
        </p>
      )}
      <div className="v-btns">
        <button
          type="button"
          className="v-btn-2"
          onClick={async () => {
            if (food) {
              await deleteFood(db, food.id);
              onRemoved(
                food.fromPrep
                  ? undefined
                  : async () => {
                      await restoreFood(db, food.id);
                      onChanged();
                    },
              );
            } else {
              await deleteDrink(db, drink!.id);
              onRemoved(async () => {
                await restoreDrink(db, drink!.id);
                onChanged();
              });
            }
          }}
        >
          Remove
        </button>
      </div>
    </Sheet>
  );
}

/** Food's search: everything logged, newest first; a result opens its day (2.0, Food notes). */
function SearchSheet({ db, onClose, onDay }: { db: SqlDriver; onClose: () => void; onDay: (day: string, id: string) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<LoggedHit[] | null>(null);
  useEffect(() => {
    let live = true;
    // A short pause after typing, so each letter does not run a search.
    const t = setTimeout(() => void searchLogged(db, q).then((h) => live && setHits(q.trim() ? h : null)), 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [db, q]);
  return (
    <Sheet title="Search" onClose={onClose}>
      <input
        className="v-input"
        type="search"
        autoFocus
        placeholder="Food or drink"
        aria-label="Food or drink"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {hits && hits.length === 0 && <p className="v-muted">Nothing logged with that name.</p>}
      {hits && hits.length > 0 && (
        <ul className="v-list">
          {hits.map((h) => (
            <li key={`${h.kind}:${h.id}`}>
              <button type="button" className="v-list-btn" style={{ gridTemplateColumns: "64px minmax(0,1fr) auto" }} onClick={() => onDay(h.day, h.id)}>
                <span className="v-muted v-small">{fmtDM(h.day)}</span>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", color: h.kind === "drink" ? "var(--v-drink)" : undefined }}>{h.name}</span>
                <b>{h.kcal === null ? "–" : int(h.kcal)}</b>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

// The stack's colours by meal, as on the canvas; drinks are dark brown, meal prep amber.
const MEAL_COLOR: Record<string, string> = {
  breakfast: "var(--v-meal-breakfast)",
  lunch: "var(--v-food)",
  dinner: "var(--v-meal-dinner)",
  snack: "var(--v-meal-snack)",
  prep: "var(--v-meal-prep)",
  drink: "var(--v-drink)",
  other: "var(--v-border)",
};
const colorOf = (i: Item) => (i.kind === "drink" ? MEAL_COLOR.drink : i.e.fromPrep ? MEAL_COLOR.prep : (MEAL_COLOR[i.e.meal ?? "other"] ?? MEAL_COLOR.other));

/**
 * Everything eaten and drunk as one stack, first at the bottom, each block as tall as its calories,
 * with the target as a line across it. Each name sits beside its block, pushed up or down so names
 * never overlap, joined to it by a short line; macros show where there is room. While the day is under
 * its target, what is left is a short block of its own at the top, not empty space as tall as its
 * calories (the owner's call, web canvas A02): the eaten blocks get the height.
 */
function Stack({ items, target, onOpen }: { items: Item[]; target: number | null; onOpen: (id: string) => void }) {
  const total = items.reduce((s, i) => s + kcalOf(i), 0);
  const left = target !== null && total > 0 && target > total ? target - total : 0;
  const REST = left ? 48 : 0;
  const top = left ? total : Math.max(total, target ?? 0, 1) * 1.03;
  const LH = 17;
  const MIN_H = 440;
  const lines = (name: string) => {
    let c = 1;
    let w = 0;
    for (const x of name.split(" ")) {
      if (w && w + 1 + x.length > 24) {
        c++;
        w = x.length;
      } else w += (w ? 1 : 0) + x.length;
    }
    return c;
  };
  const blk = items.map((i) => {
    const need = lines(i.e.name);
    const room = Math.floor(((kcalOf(i) / top) * (MIN_H - REST) + 3) / LH);
    return { i, need, nl: Math.max(1, Math.min(need, room)), more: i.kind === "food" && room > need, h: 0, y: 0, m: 0, lh: 0 };
  });
  const hOf = (b: (typeof blk)[number]) => Math.max(22, (b.nl + (b.more ? 1 : 0)) * LH + 2);
  const sumH = () => blk.reduce((a, b) => a + hOf(b), REST);
  if (sumH() > MIN_H) for (const b of blk) b.more = false;
  for (const b of blk) {
    const was = b.nl;
    b.nl = Math.min(3, b.need);
    if (sumH() > MIN_H) b.nl = was;
  }
  const HH = Math.max(MIN_H, sumH());
  let up = 0;
  for (const b of blk) {
    b.h = (kcalOf(b.i) / top) * (HH - REST);
    up += b.h;
    b.y = HH - up;
    b.lh = hOf(b);
    b.m = b.y + b.h / 2;
  }
  blk.forEach((b, n) => {
    b.m = Math.min(b.m, n ? blk[n - 1].m - (blk[n - 1].lh + b.lh) / 2 : HH - b.lh / 2);
  });
  for (let n = blk.length - 1; n >= 0; n--) {
    const u = blk[n + 1];
    blk[n].m = Math.max(blk[n].m, u ? u.m + (u.lh + blk[n].lh) / 2 : REST + blk[n].lh / 2);
  }
  const targetY = left ? 0 : target !== null ? HH - (target / top) * HH - 1 : null;
  return (
    <div className="v-stack" style={{ height: HH }}>
      <LeaderLines height={HH} left={92} lines={blk.map((b) => ({ key: b.i.e.id, from: b.y + b.h / 2, to: b.m }))} />
      {blk.map((b) => (
        <span key={`b${b.i.e.id}`} className="v-stack-block" style={{ top: b.y, height: Math.max(1, b.h - 2), background: colorOf(b.i) }} />
      ))}
      {blk.map((b) => {
        const f = b.i.kind === "food" ? b.i.e : null;
        return (
          <button
            key={`l${b.i.e.id}`}
            type="button"
            className="v-stack-label"
            style={{ top: b.m - b.lh / 2, height: b.lh }}
            aria-label={`${b.i.e.name}, ${int(kcalOf(b.i))} kcal`}
            onClick={() => onOpen(b.i.e.id)}
          >
            <span style={{ minWidth: 0 }}>
              <span className="v-clamp" style={{ WebkitLineClamp: b.nl }}>
                {b.i.e.name}
              </span>
              {b.more && f && (
                <span className="v-muted" style={{ display: "block", fontSize: 12 }}>
                  P {int(f.proteinG ?? 0)} C {int(f.carbsG ?? 0)} F {int(f.fatG ?? 0)}
                </span>
              )}
            </span>
            <b>{int(kcalOf(b.i))}</b>
          </button>
        );
      })}
      {left > 0 && (
        <div className="v-stack-rest" style={{ height: REST - 4 }}>
          <span>{int(left)} left</span>
        </div>
      )}
      {targetY !== null && (
        <div className="v-stack-target" style={{ top: targetY }}>
          <span>Target {int(target!)}</span>
        </div>
      )}
    </div>
  );
}
