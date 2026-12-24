import type { DayTotals, NutritionTargets } from "../../domain/food/food";
import { MEAL_NAME, MEAL_ORDER, summarizeRange, type MealKind, type RangeItem } from "../../domain/food/rangeSummary";
import { DeskBars, DeskCard, DeskLine, DeskSplit } from "../../ui/desk";
import { fmtDM, fmtMonth, fmtShort, int } from "../../ui/kit";
import { FoodHead, KIND_COLOR, TopFoods } from "./parts";

/**
 * Food's 7 days, 4 weeks and Year on a computer (web canvas, 24 Dec 2026, the owner's picks): 7 days C,
 * seven small stacks, one per day; 4 weeks C, one card per week; Year B, the year by season with the
 * drinks month by month. The phone keeps RangeFood.
 */

type Props = {
  days: DayTotals[];
  items: RangeItem[];
  targets: NutritionTargets | null;
  drinksGoal: number | null;
  onEntry: (day: string, id: string) => void;
};

const kinds = (xs: RangeItem[]) => MEAL_ORDER.filter((k) => k !== "other" && xs.some((x) => x.kind === k));
const kcalBy = (xs: RangeItem[], k: MealKind) => xs.filter((x) => x.kind === k).reduce((a, x) => a + x.kcal, 0);
const mostEaten = (xs: RangeItem[]) => {
  const n = new Map<string, number>();
  for (const x of xs) if (x.kind !== "drink") n.set(x.name, (n.get(x.name) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};
const perDay = (ds: DayTotals[], k: "calories" | "proteinG" | "carbsG" | "fatG") => ds.reduce((a, d) => a + (d[k] ?? 0), 0) / Math.max(1, ds.length);

function Head({ days, items, targets, drinksGoal, note }: Omit<Props, "onEntry"> & { note: string }) {
  const drinks = items.filter((x) => x.kind === "drink").length;
  // As on the phone: the average on top counts drinks too, and says how much of it they were.
  const sum = summarizeRange(
    items,
    days.map((d) => d.day),
    false,
  );
  return (
    <div className="v-desk-two" style={{ alignItems: "end" }}>
      <div>
        <FoodHead
          total={sum.perDay}
          drinks={sum.drinksPerDay}
          target={targets?.calories ?? null}
          macros={[
            { name: "Protein", v: perDay(days, "proteinG"), goal: targets?.proteinG ?? null },
            { name: "Carbs", v: perDay(days, "carbsG"), goal: targets?.carbsG ?? null },
            { name: "Fat", v: perDay(days, "fatG"), goal: targets?.fatG ?? null },
            { name: "Drinks/wk", v: (drinks / Math.max(1, days.length)) * 7, goal: drinksGoal, unit: "" },
          ]}
        />
        <p className="v-muted" style={{ margin: "6px 0 0" }}>
          {note}
        </p>
      </div>
      <div className="v-desk-legend">
        {kinds(items).map((k) => (
          <span key={k}>
            <i style={{ background: KIND_COLOR[k] }} />
            {MEAL_NAME[k]}
          </span>
        ))}
      </div>
    </div>
  );
}

const onTarget = (days: DayTotals[], t: number | null) => (t === null ? null : days.filter((d) => d.entries > 0 && (d.calories ?? 0) <= t).length);

function DrinksCard({ items, title }: { items: RangeItem[]; title: string }) {
  const ds = items.filter((x) => x.kind === "drink");
  const spent = ds.reduce((a, x) => a + (x.price ?? 0), 0);
  const byDay = new Map<string, number>();
  for (const x of ds) byDay.set(x.day, (byDay.get(x.day) ?? 0) + 1);
  const rows = [...byDay.entries()].sort();
  const top = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <DeskCard title={title} note={`${ds.length}${spent > 0 ? ` · €${spent.toFixed(2)}` : ""}`}>
      {rows.length === 0 ? (
        <p className="v-muted" style={{ margin: 0 }}>
          No drinks.
        </p>
      ) : (
        rows.map(([d, n]) => (
          <div key={d} className="v-desk-drink">
            <span>{fmtShort(d).replace(",", "")}</span>
            <span className="v-desk-drink-bar">
              <i style={{ width: `${(n / top) * 100}%` }} />
            </span>
            <b>{n}</b>
          </div>
        ))
      )}
    </DeskCard>
  );
}

// ---- 7 days C ----

export function FoodWeekDesk(p: Props) {
  const t = p.targets?.calories ?? null;
  const top = Math.max(1, t ?? 0, ...p.days.map((d) => d.calories ?? 0)) * 1.08;
  const ks = kinds(p.items);
  const s = summarizeRange(
    p.items,
    p.days.map((d) => d.day),
    false,
  );
  const on = onTarget(p.days, t);
  return (
    <div className="v-desk">
      <Head {...p} note={on === null ? `${p.days.length} days` : `${on} of ${p.days.length} days on target`} />
      <div className="v-desk-stacks" style={{ gridTemplateColumns: `repeat(${p.days.length}, minmax(0, 1fr))` }}>
        {p.days.map((d) => {
          const xs = p.items.filter((x) => x.day === d.day);
          return (
            <div key={d.day} className="v-desk-stackday" aria-label={`${fmtShort(d.day)}: ${int(d.calories ?? 0)} kcal`}>
              <span className="v-muted v-small">{fmtShort(d.day).replace(",", "")}</span>
              <b className="v-desk-n">{d.entries ? int(d.calories ?? 0) : "–"}</b>
              <span className="v-desk-stack" aria-hidden>
                {t !== null && <em style={{ bottom: `${(t / top) * 100}%` }} />}
                {ks.map((k) => {
                  const v = kcalBy(xs, k);
                  return v > 0 ? <i key={k} style={{ height: `${(v / top) * 100}%`, background: KIND_COLOR[k] }} /> : null;
                })}
              </span>
            </div>
          );
        })}
      </div>
      <div className="v-desk-two">
        <section className="v-desk-card" aria-label="What added the most">
          <TopFoods top={s.top} onEntry={p.onEntry} />
        </section>
        <DrinksCard items={p.items} title="Drinks" />
      </div>
    </div>
  );
}

// ---- 4 weeks C ----

export function FoodWeeksDesk(p: Props) {
  const t = p.targets?.calories ?? null;
  const weeks = Array.from({ length: Math.ceil(p.days.length / 7) }, (_, i) => p.days.slice(i * 7, i * 7 + 7));
  const ks = kinds(p.items);
  const top = Math.max(1, t ?? 0, ...p.days.map((d) => d.calories ?? 0)) * 1.08;
  const s = summarizeRange(
    p.items,
    p.days.map((d) => d.day),
    true,
  );
  const on = onTarget(p.days, t);
  const labels = p.days.map((d, i) => (i % 4 === 0 ? String(Number(d.day.slice(8))) : "")).filter(Boolean);
  return (
    <div className="v-desk">
      <Head {...p} note={on === null ? `${p.days.length} days` : `${on} of ${p.days.length} days on target`} />
      <div className="v-desk-weeks">
        {weeks.map((g) => {
          const xs = p.items.filter((x) => x.day >= g[0].day && x.day <= g[g.length - 1].day);
          const most = mostEaten(xs);
          return (
            <section key={g[0].day} className="v-desk-weekcard" aria-label={`${fmtDM(g[0].day)}–${fmtDM(g[g.length - 1].day)}`}>
              <b className="v-desk-name">
                {fmtDM(g[0].day)}–{fmtDM(g[g.length - 1].day)}
              </b>
              <span className="v-muted v-small">{int(perDay(g, "calories"))} kcal a day</span>
              <span className="v-desk-minibars v-desk-ministack" aria-hidden>
                {g.map((d) => (
                  <span key={d.day}>
                    {ks.map((k) => {
                      const v = kcalBy(
                        xs.filter((x) => x.day === d.day),
                        k,
                      );
                      return v > 0 ? <i key={k} style={{ height: `${(v / top) * 100}%`, background: KIND_COLOR[k] }} /> : null;
                    })}
                  </span>
                ))}
                {t !== null && <em style={{ bottom: `${(t / top) * 100}%` }} />}
              </span>
              <DeskSplit parts={ks.map((k) => ({ v: kcalBy(xs, k), color: KIND_COLOR[k] }))} label="The week by meal" />
              <span className="v-small">
                Most: <b>{most ?? "–"}</b>
              </span>
              <span className="v-muted v-small">
                Drinks {xs.filter((x) => x.kind === "drink").length} · protein {int(perDay(g, "proteinG"))} g a day
              </span>
            </section>
          );
        })}
      </div>
      <div className="v-desk-row3">
        <DeskCard title="Eaten each day" note={t ? `target ${int(t)}` : "kcal"}>
          <DeskLine
            values={p.days.map((d) => (d.entries ? d.calories : null))}
            labels={labels}
            names={p.days.map((d) => fmtShort(d.day))}
            fmt={(v) => `${int(v)} kcal`}
            label="Eaten each day"
            color="var(--v-food)"
            target={t}
          />
        </DeskCard>
        <DeskCard title="Protein" note="g a day">
          <DeskLine
            values={p.days.map((d) => (d.entries ? d.proteinG : null))}
            labels={labels}
            names={p.days.map((d) => fmtShort(d.day))}
            fmt={(v) => `${int(v)} g`}
            label="Protein each day"
            color="var(--v-blue)"
            target={p.targets?.proteinG ?? null}
          />
        </DeskCard>
        <section className="v-desk-card" aria-label="What added the most">
          <TopFoods top={s.top} onEntry={p.onEntry} />
        </section>
      </div>
    </div>
  );
}

// ---- Year B ----

const SEASONS = [
  { name: "Winter", months: ["01", "02", "03"] },
  { name: "Spring", months: ["04", "05", "06"] },
  { name: "Summer", months: ["07", "08", "09"] },
  { name: "Autumn", months: ["10", "11", "12"] },
];

export function FoodYearDesk(p: Props & { year: string }) {
  const t = p.targets?.calories ?? null;
  const ks = kinds(p.items);
  const month = (m: string) => p.days.filter((d) => d.day.slice(5, 7) === m && d.entries > 0);
  const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
  const mEaten = months.map((m) => (month(m).length ? perDay(month(m), "calories") : null));
  const drinksIn = (ms: string[]) => p.items.filter((x) => x.kind === "drink" && ms.includes(x.day.slice(5, 7)));
  const mDrinks = months.map((m) => drinksIn([m]).length);
  const mSpent = months.map((m) => drinksIn([m]).reduce((a, x) => a + (x.price ?? 0), 0));
  const logged = p.days.filter((d) => d.entries > 0);
  const meals = p.items.filter((x) => x.kind !== "drink").length;
  const foods = new Set(p.items.filter((x) => x.kind !== "drink").map((x) => x.name.toLowerCase())).size;
  const mLetters = months.map((m) => fmtMonth(`${p.year}-${m}`).slice(0, 1));
  return (
    <div className="v-desk">
      <section className="v-desk-hero" aria-label={`Your ${p.year} in food`}>
        <div>
          <span>Your {p.year} in food</span>
          <b>
            {int(meals)} meals, {int(logged.length)} days
          </b>
        </div>
        <div className="v-desk-hero-stats">
          {[
            ["A day", `${int(perDay(logged, "calories"))} kcal`],
            ["On target", t === null ? "–" : `${onTarget(p.days, t)} days`],
            ["Different foods", int(foods)],
            ["Drinks", int(p.items.length - meals)],
          ].map(([a, b]) => (
            <div key={a} className="v-desk-stat">
              <span>{a}</span>
              <b>{b}</b>
            </div>
          ))}
        </div>
      </section>
      <div className="v-desk-seasons">
        {SEASONS.map((se) => {
          const ds = p.days.filter((d) => se.months.includes(d.day.slice(5, 7)) && d.entries > 0);
          const xs = p.items.filter((x) => se.months.includes(x.day.slice(5, 7)));
          return (
            <section key={se.name} className="v-desk-season" aria-label={se.name}>
              <span className="v-desk-card-head">
                <b className="v-desk-name">{se.name}</b>
                <span className="v-muted v-small">
                  {fmtMonth(`${p.year}-${se.months[0]}`).slice(0, 3)}–{fmtMonth(`${p.year}-${se.months[2]}`).slice(0, 3)}
                </span>
              </span>
              <span className="v-desk-stats v-desk-stats-2">
                <span className="v-desk-stat">
                  <span className="v-muted">Eaten</span>
                  <b>{ds.length ? int(perDay(ds, "calories")) : "–"}</b>
                  <span className="v-muted v-small">kcal a day</span>
                </span>
                <span className="v-desk-stat">
                  <span className="v-muted">Drinks</span>
                  <b>{int(drinksIn(se.months).length)}</b>
                </span>
              </span>
              <span className="v-muted v-small">Most eaten</span>
              <b>{mostEaten(xs) ?? "–"}</b>
              <DeskSplit parts={ks.map((k) => ({ v: kcalBy(xs, k), color: KIND_COLOR[k] }))} label={`${se.name} by meal`} />
              <DeskBars
                values={se.months.map((m) => mDrinks[Number(m) - 1])}
                labels={se.months.map((m) => fmtMonth(`${p.year}-${m}`).slice(0, 3))}
                label={`${se.name}: drinks each month`}
                color="var(--v-drink)"
                height={70}
              />
            </section>
          );
        })}
      </div>
      <div className="v-desk-row3">
        <DeskCard title="Eaten" note="kcal a day, each month">
          <DeskBars values={mEaten} labels={mLetters} label="Eaten a day, each month" color="var(--v-food)" target={t} />
        </DeskCard>
        <DeskCard title="Drinks, month by month" note={`${int(p.items.length - meals)} in the year`}>
          <DeskBars values={mDrinks} labels={mLetters} label="Drinks each month" color="var(--v-drink)" />
        </DeskCard>
        <DeskCard title="Spent on drinks" note="€ a month">
          <DeskBars values={mSpent} labels={mLetters} label="Spent on drinks each month" color="var(--v-meal-prep)" />
        </DeskCard>
      </div>
    </div>
  );
}
