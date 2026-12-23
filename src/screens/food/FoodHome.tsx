import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { addDays, localDateTimeToMs } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import {
  dayFood,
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
import { Title, AutoNumber, DateTimeSheet, fmtDM, fmtShort, fmtTime, int, RangeSheet, Seg, Sheet, Svg, useSay } from "../../ui/kit";
import { Macros } from "../today/TodayScreen";
import { useWide } from "../../ui/wide";
import { QuickLog } from "../add/QuickLog";
import { QuickAdd } from "../add/QuickAdd";
import { searchLogged, type LoggedHit } from "../../domain/food/search";

/**
 * Food (2.0): the day's total against the target, then everything eaten and drunk stacked up to
 * it. A tap opens the entry: calories, protein, carbs and fat (a drink: calories and price) save
 * by themselves; its day and time open the shared calendar and clock; Change opens the rest.
 */

type FPeriod = "day" | "7" | "28";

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
  const [searching, setSearching] = useState(false);
  const [local, setLocal] = useState(0);
  const n = period === "7" ? 7 : 28;
  const from = range?.from ?? (period === "day" ? end : addDays(end, -(n - 1)));
  const to = range?.to ?? end;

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
    setEnd(addDays(end, (period === "day" ? 1 : n) * dir));
  };
  const label = period === "day" ? (from === now ? "Today" : fmtShort(from)) : `${fmtDM(from)} – ${fmtDM(to)}`;
  const openItem = items.find((i) => i.e.id === open) ?? null;
  const top = Math.max(target ?? 0, total, 1);

  return (
    <div className="v-page v-wide" ref={page}>
      <header className="v-pagebar">
        <div className="v-head">
          <Title>Food</Title>
          <span style={{ display: "flex", gap: 8 }}>
            <button type="button" className="v-icon-btn" aria-label="Search what you logged" onClick={() => setSearching(true)}>
              {Svg.search}
            </button>
            {!(wide && period === "day") && (
              <button type="button" className="v-btn v-small-btn" onClick={() => setAdding(true)}>
                Add
              </button>
            )}
          </span>
        </div>
        <Seg
          label="Period"
          items={[
            { id: "day", label: "Day" },
            { id: "7", label: "7 days" },
            { id: "28", label: "4 weeks" },
          ]}
          value={period}
          onChange={(p) => {
            setRange(null);
            setPeriod(p);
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
          <button type="button" className="v-icon-btn" aria-label="Next" disabled={to >= now} onClick={() => step(1)}>
            {Svg.next}
          </button>
        </div>
      </header>
      {period === "day" ? (
        <div className="v-cols v-cols-side">
          <div className="v-col">
            <section aria-label="The day" className="v-section">
              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <span className="v-big">{int(total)}</span>
                {target && <span className="v-muted">/ {int(target)} kcal</span>}
              </div>
              <div style={{ marginTop: 14 }}>
                <Macros
                  rows={[
                    { name: "Protein", v: sum("proteinG"), goal: targets?.proteinG ?? null },
                    { name: "Carbs", v: sum("carbsG"), goal: targets?.carbsG ?? null },
                    { name: "Fat", v: sum("fatG"), goal: targets?.fatG ?? null },
                  ]}
                />
              </div>
            </section>
            {wide && (
              <section aria-label="Add" className="v-section">
                <Suspense>
                  <AddPanel db={db} version={version} onChanged={changed} />
                </Suspense>
              </section>
            )}
          </div>
          <div className="v-col">
            <section aria-label="Everything eaten, stacked up to the target" className="v-section">
              {items.length === 0 ? (
                <div className="v-empty">
                  <p style={{ margin: "0 0 12px" }}>Nothing logged yet.</p>
                  <button type="button" className="v-btn" onClick={() => setAdding(true)}>
                    Add it yourself
                  </button>
                </div>
              ) : (
                <ul className="v-list">
                  {[...items].reverse().map((i) => {
                    const k = kcalOf(i);
                    return (
                      <li key={i.e.id} style={{ display: "grid", gridTemplateColumns: "8px 1fr", gap: 10, borderTop: 0 }}>
                        <span
                          aria-hidden
                          style={{
                            alignSelf: "stretch",
                            minHeight: 44,
                            height: `${Math.max(44, (k / top) * 360)}px`,
                            borderRadius: 4,
                            background: i.kind === "drink" ? "var(--v-drink)" : "var(--v-food)",
                          }}
                        />
                        <button type="button" className="v-list-btn" style={{ gridTemplateColumns: "48px minmax(0,1fr) auto" }} onClick={() => setOpen(i.e.id)}>
                          <span className="v-muted v-small">{fmtTime(at(i))}</span>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{i.e.name}</span>
                          <b>{int(k)}</b>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {target && (
                <p className="v-small" style={{ color: "var(--v-blue)", margin: "8px 0 0" }}>
                  Target {int(target)} · {total > target ? `${int(total - target)} over` : `${int(target - total)} left`}
                </p>
              )}
            </section>
          </div>
        </div>
      ) : (
        <RangeFood days={days} targets={targets} from={from} to={to} onDay={(d) => (setRange(null), setPeriod("day"), setEnd(d))} />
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
        />
      )}
      {searching && (
        <SearchSheet
          db={db}
          onClose={() => setSearching(false)}
          onDay={(d) => {
            setSearching(false);
            setRange(null);
            setPeriod("day");
            setEnd(d);
          }}
        />
      )}
      {adding && (
        <Sheet title="Add" onClose={() => setAdding(false)}>
          <Suspense>
            <AddPanel db={db} version={version} onChanged={changed} onMore={() => setAdding(false)} />
          </Suspense>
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
  from,
  to,
  onDay,
}: {
  days: DayTotals[];
  targets: NutritionTargets | null;
  from: string;
  to: string;
  onDay: (d: string) => void;
}) {
  const by = new Map(days.map((d) => [d.day, d]));
  const list: string[] = [];
  for (let d = to; d >= from; d = addDays(d, -1)) list.push(d);
  const logged = days.filter((d) => d.entries > 0);
  const avg = (k: "calories" | "proteinG" | "carbsG" | "fatG") => (logged.length ? logged.reduce((s, d) => s + (d[k] ?? 0), 0) / logged.length : null);
  const top = Math.max(1, targets?.calories ?? 0, ...logged.map((d) => d.calories ?? 0));
  return (
    <div className="v-cols v-cols-side">
      <section aria-label="Averages" className="v-section v-col">
        <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
          <span className="v-big">{avg("calories") === null ? "–" : int(avg("calories")!)}</span>
          <span className="v-muted">kcal a day{targets?.calories ? ` / ${int(targets.calories)}` : ""}</span>
        </div>
        <div style={{ marginTop: 14 }}>
          <Macros
            rows={[
              { name: "Protein", v: avg("proteinG"), goal: targets?.proteinG ?? null },
              { name: "Carbs", v: avg("carbsG"), goal: targets?.carbsG ?? null },
              { name: "Fat", v: avg("fatG"), goal: targets?.fatG ?? null },
            ]}
          />
        </div>
      </section>
      <section className="v-rows v-col" aria-label="Days">
        {list.map((d) => {
          const t = by.get(d);
          const k = t && t.entries > 0 ? (t.calories ?? 0) : null;
          return (
            <button key={d} type="button" onClick={() => onDay(d)}>
              <span className="v-small">{fmtShort(d)}</span>
              <span className="v-meter" aria-hidden>
                <i style={{ width: `${((k ?? 0) / top) * 100}%` }} />
                {targets?.calories && <em style={{ left: `${(targets.calories / top) * 100}%` }} />}
              </span>
              <b className="v-num">{k === null ? "–" : int(k)}</b>
              <span className="v-chev">{Svg.chev}</span>
            </button>
          );
        })}
      </section>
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
}: {
  db: SqlDriver;
  item: Item;
  onClose: () => void;
  onChanged: () => void;
  onRemoved: (undo?: () => Promise<void>) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [when, setWhen] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState(item.e.name);
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
      setError(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save it");
    }
  };
  const tz = timeZone();
  const food = item.kind === "food" ? item.e : null;
  const drink = item.kind === "drink" ? item.e : null;
  const saveFood = (patch: Partial<FoodEntry> & { atMs?: number }) =>
    run(async () => {
      const f = { ...food!, ...patch };
      await updateFood(db, f.id, {
        name: f.name,
        meal: f.meal,
        calories: f.calories,
        proteinG: f.proteinG,
        carbsG: f.carbsG,
        fatG: f.fatG,
        notes: f.notes,
        atMs: patch.atMs,
        timeZone: tz,
      });
    });
  const saveDrink = (patch: Partial<DrinkEntry> & { atMs?: number }) =>
    run(async () => {
      const d = { ...drink!, ...patch };
      await updateDrink(db, d.id, {
        name: d.name,
        volumeMl: d.volumeMl,
        abvPercent: d.abvPercent,
        calories: d.kcal,
        price: d.price,
        atMs: patch.atMs ?? d.drunkAtMs,
        timeZone: tz,
      });
    });
  const atMs = food ? food.eatenAtMs : drink!.drunkAtMs;
  const day = food ? food.localDay : drink!.localDay;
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
    <Sheet title={item.e.name} onClose={onClose}>
      <div className="v-grid2" style={{ gap: 12, marginTop: 10 }}>
        {food ? (
          <>
            <AutoNumber label="Calories" value={food.calories} max={10_000} onSave={(v) => void saveFood({ calories: v })} />
            <AutoNumber label="Protein" unit="g" value={food.proteinG} max={1000} onSave={(v) => void saveFood({ proteinG: v })} />
            <AutoNumber label="Carbs" unit="g" value={food.carbsG} max={1000} onSave={(v) => void saveFood({ carbsG: v })} />
            <AutoNumber label="Fat" unit="g" value={food.fatG} max={1000} onSave={(v) => void saveFood({ fatG: v })} />
          </>
        ) : (
          <>
            <AutoNumber label="Calories" value={drink!.kcalEstimated ? null : drink!.kcal} max={5000} onSave={(v) => void saveDrink({ kcal: v as number })} />
            <AutoNumber label="Price" value={drink!.price} max={10_000} onSave={(v) => void saveDrink({ price: v })} />
          </>
        )}
      </div>
      <button
        type="button"
        className="v-row-btn"
        style={{ marginTop: 14 }}
        aria-label={`${fmtShort(day)}, ${hhmm(atMs)}, change the day or time`}
        onClick={() => setWhen(true)}
      >
        <span className="v-grow">
          {fmtShort(day)}, {hhmm(atMs)}
        </span>
        <span className="v-chev">{Svg.chev}</span>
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
        <button type="button" className="v-btn-2" onClick={() => setNaming(true)}>
          Change
        </button>
        <button
          type="button"
          className="v-btn-2 v-danger"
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
function SearchSheet({ db, onClose, onDay }: { db: SqlDriver; onClose: () => void; onDay: (day: string) => void }) {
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
              <button type="button" className="v-list-btn" style={{ gridTemplateColumns: "64px minmax(0,1fr) auto" }} onClick={() => onDay(h.day)}>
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

/** Typing what was had, then food and drinks had before: in a sheet on a phone, beside the day on a computer. */
function AddPanel({ db, version, onChanged, onMore }: { db: SqlDriver; version: number; onChanged: () => void; onMore?: () => void }) {
  return (
    <>
      <QuickAdd db={db} version={version} onChanged={onChanged} compact />
      <h3 className="v-h2" style={{ marginTop: 16 }}>
        Food
      </h3>
      <QuickLog db={db} kind="food" version={version} onChanged={onChanged} onMore={onMore ?? (() => {})} />
      <h3 className="v-h2" style={{ marginTop: 16 }}>
        Drink
      </h3>
      <QuickLog db={db} kind="drink" version={version} onChanged={onChanged} onMore={onMore ?? (() => {})} />
    </>
  );
}
