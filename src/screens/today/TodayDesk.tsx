import { useEffect, useState } from "react";
import { addDays } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import type { DashDay, Dashboard } from "../../domain/dashboard/dashboard";
import { todayCards, type NextUp } from "../../domain/dashboard/today";
import type { FoodEntry } from "../../domain/food/food";
import type { DrinkEntry } from "../../domain/alcohol/alcohol";
import type { DayNote } from "../../domain/journal/entries";
import { addMove, undoMove } from "../../domain/mealprep/mealPrep";
import type { ShoppingList } from "../../domain/mealprep/lists";
import type { EnergySnapshot } from "../../domain/energy/snapshots";
import type { BurnSession } from "../../domain/dashboard/intraday";
import { loadYearSummary, type YearSummary } from "../../domain/dashboard/year";
import { timeZone, today } from "../../ui/common";
import { DeskBars, DeskCard, DeskLine, MiniRing } from "../../ui/desk";
import { fmtDM, fmtShort, fmtTime, fmtWeekday, int, Svg, useSay } from "../../ui/kit";
import { Balance, HowAreYou, Macros, Ring, hm, signed } from "./parts";

/**
 * Today on a computer (web canvas, 24 Dec 2026, the owner's picks): Today A, the day in two columns
 * with its details and four charts under it; 7 days A, one card per day; 4 weeks C, one card per
 * week that opens as its days; Year C2, the year at the top, then one card per season. The phone
 * layouts in TodayScreen stay as they are.
 */

const median = (xs: (number | null)[]) => {
  const h = xs.filter((n): n is number => n !== null).sort((a, b) => a - b);
  return h.length ? h[Math.floor(h.length / 2)] : null;
};
const mean = (xs: (number | null)[]) => {
  const h = xs.filter((n): n is number => n !== null);
  return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null;
};
const dash = (n: number | null, f: (n: number) => string = int) => (n === null ? "–" : f(n));
const letter = (day: string) => fmtWeekday(day).slice(0, 3);

/** A body value a day (sleep, Body Battery) for the given days, from the span's trend. */
const along = (d: Dashboard, k: "sleep" | "bodyBatteryHigh" | "restingHr", days: string[]) =>
  days.map((day) => {
    const i = d.trendDays.indexOf(day);
    return i < 0 ? null : d.body[k].trend[i];
  });

function Stat({ name, value, sub }: { name: string; value: string; sub?: string }) {
  return (
    <div className="v-desk-stat">
      <span className="v-muted">{name}</span>
      <b>{value}</b>
      {sub && <span className="v-muted v-small">{sub}</span>}
    </div>
  );
}

// ---- Today A ----

export interface DayDeskData {
  d: Dashboard;
  usual: Dashboard | null;
  food: FoodEntry[];
  drinks: DrinkEntry[];
  note: DayNote | null;
  next: NextUp | null;
  list: ShoppingList | null;
  snaps: EnergySnapshot[];
  /** The day's workouts, so the burned line climbs at their hours. */
  sessions: BurnSession[];
  weekDrinks: number | null;
  drinksGoal: number | null;
}

export function DayDesk({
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
  data: DayDeskData;
  onFood: () => void;
  onShopping: () => void;
  onPrep: () => void;
  onChanged: () => void;
}) {
  const say = useSay();
  const [picked, setPicked] = useState<string | null>(null);
  const { d, usual } = data;
  const t = d.targets;
  const foodK = data.food.reduce((s, f) => s + (f.calories ?? 0), 0);
  const drinkK = data.drinks.reduce((s, x) => s + x.kcal, 0);
  const eaten = foodK + drinkK;
  const burned = d.burned.total;
  const entries = [
    ...data.food.map((f) => ({
      id: f.id,
      at: f.eatenAtMs,
      name: f.name,
      k: f.calories,
      more: [f.proteinG, f.carbsG, f.fatG].some((x) => x !== null)
        ? `${int(f.proteinG ?? 0)} g protein, ${int(f.carbsG ?? 0)} g carbs, ${int(f.fatG ?? 0)} g fat`
        : "",
      note: f.notes ?? "",
    })),
    ...data.drinks.map((x) => ({ id: x.id, at: x.drunkAtMs, name: x.name, k: x.kcal as number | null, more: "", note: x.notes ?? "" })),
  ].sort((a, b) => a.at - b.at);
  const cards = todayCards({ isToday, note: data.note, list: data.list, next: data.next });
  const u = (k: "sleep" | "bodyBatteryHigh" | "restingHr") => (usual ? median(usual.body[k].trend) : null);
  const uSteps = usual ? median(usual.days.map((x) => x.steps)) : null;
  // The last seven days up to this one, for the charts under the day.
  const week = Array.from({ length: 7 }, (_, i) => addDays(day, i - 6));
  const eatenOf = (x: string) => (x === day ? eaten : (usual?.days.find((y) => y.day === x)?.eatenKcal ?? null));
  const stepsOf = (x: string) => {
    const i = d.trendDays.indexOf(x);
    return i < 0 ? null : d.activityTrend.steps[i];
  };
  const big = t.kcal ? Math.abs(t.kcal - eaten) : eaten;
  const what = t.kcal ? (eaten > t.kcal ? `kcal over ${int(t.kcal)}` : `kcal left of ${int(t.kcal)}`) : "kcal eaten";
  return (
    <div className="v-desk">
      <div className="v-desk-top">
        <div className="v-desk-head">
          <Ring food={foodK} drinks={drinkK} target={t.kcal} label={`${int(eaten)} kcal eaten${t.kcal ? ` of ${int(t.kcal)}` : ""}`} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="v-desk-big">{int(big)}</div>
            <div className="v-muted">
              {what} · eaten {int(eaten)}
              {burned !== null ? ` · burned ${int(burned)}${isToday ? " so far" : ""}` : ""}
            </div>
            <Macros
              rows={[
                { name: "Protein", v: d.protein.total, goal: t.protein },
                { name: "Carbs", v: d.carbs.total, goal: t.carbs },
                { name: "Fat", v: d.fat.total, goal: t.fat },
              ]}
            />
          </div>
        </div>
        <div className="v-desk-stats" aria-label="From the watch">
          <Stat name="Steps" value={dash(d.steps.total)} sub={`${isToday ? "so far, " : ""}usual ${dash(uSteps)}`} />
          <Stat name="Sleep" value={dash(d.body.sleep.total, hm)} sub={`usual ${dash(u("sleep"), hm)}`} />
          <Stat name="Body Battery" value={dash(d.body.bodyBatteryHigh.total)} sub={`usual ${dash(u("bodyBatteryHigh"))}`} />
          <Stat name="Resting HR" value={d.body.restingHr.total === null ? "–" : `${int(d.body.restingHr.total)} bpm`} sub={`usual ${dash(u("restingHr"))}`} />
        </div>
      </div>
      <div className="v-desk-mid">
        <div className="v-desk-card">
          <Balance d={d} day={day} isToday={isToday} food={data.food} drinks={data.drinks} snaps={data.snaps} sessions={data.sessions} />
        </div>
        <section className="v-desk-card" aria-label="What I ate">
          <div className="v-desk-card-head">
            <b>What I ate</b>
            <span className="v-muted">{entries.length === 1 ? "1 entry" : `${entries.length} entries`}</span>
          </div>
          {entries.length === 0 ? (
            <button type="button" className="v-row-btn" onClick={onFood}>
              <span className="v-grow v-muted">Nothing logged{isToday ? " yet" : ""}</span>
              <b>Add</b>
            </button>
          ) : (
            <ul className="v-list">
              {entries.map((e) => (
                <li key={e.id}>
                  <button type="button" className="v-list-btn" aria-expanded={picked === e.id} onClick={() => setPicked(picked === e.id ? null : e.id)}>
                    <span className="v-muted v-small">{fmtTime(e.at)}</span>
                    <span>{e.name}</span>
                    <b>{e.k === null ? "–" : int(e.k)}</b>
                  </button>
                  {picked === e.id && (
                    <div className="v-desk-open">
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
          )}
          <div className="v-desk-foot">
            <span className="v-muted">Drinks</span>
            <b>
              {int(data.drinks.length)}
              {data.weekDrinks !== null ? ` · ${int(data.weekDrinks)}${data.drinksGoal ? ` of ${int(data.drinksGoal)}` : ""} this week` : ""}
            </b>
          </div>
        </section>
        <div className="v-desk-side">
          {cards.next && data.next && (
            <section className="v-desk-card" aria-label={data.next.meal === "lunch" ? "Lunch" : "Tonight"}>
              <span className="v-muted v-small">{data.next.meal === "lunch" ? "Lunch" : "Tonight"}, from meal prep</span>
              <button type="button" className="v-link v-desk-name" onClick={onPrep}>
                {data.next.name}
              </button>
              <span className="v-muted v-small">
                {data.next.fridge === 1 ? "1 portion" : `${data.next.fridge} portions`}
                {data.next.kcal !== null ? ` · ${int(data.next.kcal)} kcal` : ""}
                {data.next.kcal !== null && t.kcal ? `. After it, ${int(Math.max(0, t.kcal - eaten - data.next.kcal))} left.` : ""}
              </span>
              <button
                type="button"
                className="v-btn v-small-btn"
                style={{ marginTop: 10, alignSelf: "flex-start" }}
                onClick={async () => {
                  const id = await addMove(db, { batchId: data.next!.batchId, kind: "eat", portions: 1, timeZone: timeZone() });
                  onChanged();
                  say("Logged", async () => {
                    await undoMove(db, id);
                    onChanged();
                  });
                }}
              >
                Eat it
              </button>
            </section>
          )}
          {cards.feel && (
            <div className="v-desk-card">
              <HowAreYou db={db} day={day} note={data.note} onChanged={onChanged} />
            </div>
          )}
          {d.workouts.count > 0 && (
            <section className="v-desk-card" aria-label="Workouts">
              <span className="v-muted v-small">{d.workouts.count === 1 ? "Workout" : "Workouts"}</span>
              <b className="v-desk-name">{d.workouts.count === 1 ? "1 workout" : `${d.workouts.count} workouts`}</b>
              <span className="v-muted v-small">{hm(d.workouts.durationS)}</span>
            </section>
          )}
          {cards.shopping && data.list && (
            <button type="button" className="v-row-btn" onClick={onShopping}>
              <span className="v-grow">
                <b>Shopping</b> {data.list.name}
              </span>
              <span className="v-muted">{data.list.open} to buy</span>
              <span className="v-chev">{Svg.chev}</span>
            </button>
          )}
        </div>
      </div>
      <div className="v-desk-row4">
        <DeskCard title="This week" note="eaten, kcal">
          <DeskBars
            values={week.map(eatenOf)}
            labels={week.map(letter)}
            label="Eaten, the last 7 days"
            color="var(--v-food)"
            target={t.kcal}
            pick={6}
            height={90}
          />
        </DeskCard>
        <DeskCard title="Sleep" note="hours">
          <DeskBars
            values={along(d, "sleep", week).map((s) => (s === null ? null : s / 3600))}
            labels={week.map(letter)}
            label="Sleep, the last 7 nights"
            color="var(--v-sleep)"
            pick={6}
            height={90}
          />
        </DeskCard>
        <DeskCard title="Body Battery" note="each morning">
          <DeskLine
            values={along(d, "bodyBatteryHigh", week)}
            labels={week.map(letter)}
            names={week.map((w) => fmtShort(w))}
            label="Body Battery, the last 7 days"
            color="var(--v-good)"
            fill
            height={90}
          />
        </DeskCard>
        <DeskCard title="Steps" note={uSteps !== null ? `usual ${int(uSteps)}` : undefined}>
          <DeskBars values={week.map(stepsOf)} labels={week.map(letter)} label="Steps, the last 7 days" target={uSteps} pick={6} height={90} />
        </DeskCard>
      </div>
    </div>
  );
}

// ---- 7 days A, and a week of 4 weeks C ----

function DayCard({ x, target, on, onPick, sleep }: { x: DashDay; target: number | null; on: boolean; onPick: () => void; sleep: number | null }) {
  const e = x.eatenKcal;
  const bal = e !== null && x.burnedKcal !== null ? e - x.burnedKcal : null;
  return (
    <button
      type="button"
      className={`v-desk-daycard${on ? " v-on" : ""}`}
      aria-pressed={on}
      aria-label={`${fmtShort(x.day)}: eaten ${dash(e)}${on ? ", tap to close" : ""}`}
      onClick={onPick}
    >
      <span className="v-muted v-small">{fmtShort(x.day).replace(",", "")}</span>
      <MiniRing eaten={e ?? 0} target={target} />
      <b className="v-desk-n">{dash(e)}</b>
      <span className={`v-small ${bal !== null && bal > 0 ? "v-desk-warn" : "v-desk-good"}`}>{bal === null ? "–" : `${signed(bal)} balance`}</span>
      <span className="v-muted v-desk-tiny">
        {dash(x.steps)} steps · {dash(sleep, hm)}
      </span>
    </button>
  );
}

export function WeekDesk({ d, days, title }: { d: Dashboard; days: DashDay[]; title?: string }) {
  const [pick, setPick] = useState<string | null>(null);
  const t = d.targets;
  const names = days.map((x) => x.day);
  const sleep = along(d, "sleep", names);
  const avg = {
    eaten: mean(days.map((x) => x.eatenKcal)),
    protein: mean(days.map((x) => x.proteinG)),
    carbs: mean(days.map((x) => x.carbsG)),
    fat: mean(days.map((x) => x.fatG)),
    steps: mean(days.map((x) => x.steps)),
    sleep: mean(sleep),
    bb: mean(along(d, "bodyBatteryHigh", names)),
    rhr: mean(along(d, "restingHr", names)),
  };
  const bals = days.map((x) => (x.eatenKcal !== null && x.burnedKcal !== null ? x.eatenKcal - x.burnedKcal : null));
  const on = t.kcal === null ? 0 : days.filter((x) => x.eatenKcal !== null && x.eatenKcal <= t.kcal!).length;
  const pi = pick === null ? -1 : names.indexOf(pick);
  const px = pi >= 0 ? days[pi] : null;
  const labels = names.map(letter);
  return (
    <div className="v-desk">
      <div className="v-desk-sum">
        <span className="v-desk-big">{dash(avg.eaten)}</span>
        <span className="v-muted">
          kcal a day{t.kcal !== null ? ` · ${on} of ${days.length} days on target` : ""}
          {mean(bals) !== null ? ` · balance ${signed(mean(bals)!)} a day` : ""}
          {title ? ` · ${title}` : ""}
        </span>
      </div>
      <div className="v-desk-days" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
        {days.map((x, i) => (
          <DayCard key={x.day} x={x} target={t.kcal} sleep={sleep[i]} on={x.day === pick} onPick={() => setPick(x.day === pick ? null : x.day)} />
        ))}
      </div>
      {px ? (
        <section className="v-desk-card v-desk-dayopen" aria-label={fmtShort(px.day)}>
          <div style={{ textAlign: "center" }}>
            <MiniRing eaten={px.eatenKcal ?? 0} target={t.kcal} size={120} />
            <b style={{ display: "block" }}>{fmtShort(px.day)}</b>
          </div>
          <div className="v-desk-cmp">
            {[
              { n: "Eaten", v: px.eatenKcal, a: avg.eaten, g: t.kcal },
              { n: "Protein, g", v: px.proteinG, a: avg.protein, g: t.protein },
              { n: "Carbs, g", v: px.carbsG, a: avg.carbs, g: t.carbs },
              { n: "Fat, g", v: px.fatG, a: avg.fat, g: t.fat },
            ].map((m) => (
              <div key={m.n}>
                <span className="v-muted v-small">{m.n}</span>
                <b>{dash(m.v)}</b>
                <span className="v-muted v-desk-tiny">average {dash(m.a)}</span>
                <div className="v-bar">
                  <div style={{ width: `${m.g && m.v !== null ? Math.min(100, (m.v / m.g) * 100) : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="v-desk-stats v-desk-stats-2">
            <Stat name="Steps" value={dash(px.steps)} />
            <Stat name="Sleep" value={dash(sleep[pi], hm)} />
            <Stat name="Burned" value={dash(px.burnedKcal)} />
            <Stat name="Balance" value={bals[pi] === null ? "–" : signed(bals[pi]!)} />
          </div>
        </section>
      ) : (
        <div className="v-desk-two">
          <DeskCard title="Macros, a day">
            <Macros
              rows={[
                { name: "Protein", v: avg.protein, goal: t.protein },
                { name: "Carbs", v: avg.carbs, goal: t.carbs },
                { name: "Fat", v: avg.fat, goal: t.fat },
              ]}
            />
          </DeskCard>
          <DeskCard title="Watch, a day">
            <div className="v-desk-stats v-desk-stats-4">
              <Stat name="Steps" value={dash(avg.steps)} />
              <Stat name="Sleep" value={dash(avg.sleep, hm)} />
              <Stat name="Body Battery" value={dash(avg.bb)} />
              <Stat name="Resting HR" value={avg.rhr === null ? "–" : `${int(avg.rhr)} bpm`} />
            </div>
          </DeskCard>
        </div>
      )}
      <div className="v-desk-row3">
        <DeskCard title="Eaten" note={t.kcal ? `target ${int(t.kcal)}` : "kcal"}>
          <DeskBars
            values={days.map((x) => x.eatenKcal)}
            labels={labels}
            label="Eaten each day"
            colors={days.map((x) => (t.kcal !== null && (x.eatenKcal ?? 0) > t.kcal ? "var(--v-over)" : "var(--v-food)"))}
            target={t.kcal}
            pick={pi >= 0 ? pi : null}
          />
        </DeskCard>
        <DeskCard title="Steps" note="a day">
          <DeskBars values={days.map((x) => x.steps)} labels={labels} label="Steps each day" pick={pi >= 0 ? pi : null} />
        </DeskCard>
        <DeskCard title="Sleep" note="hours">
          <DeskBars
            values={sleep.map((s) => (s === null ? null : s / 3600))}
            labels={labels}
            label="Sleep each night"
            color="var(--v-sleep)"
            pick={pi >= 0 ? pi : null}
          />
        </DeskCard>
      </div>
    </div>
  );
}

// ---- 4 weeks C ----

export function WeeksDesk({ d }: { d: Dashboard }) {
  const [open, setOpen] = useState<number | null>(null);
  const t = d.targets;
  const weeks = Array.from({ length: Math.ceil(d.days.length / 7) }, (_, i) => d.days.slice(i * 7, i * 7 + 7));
  const span = (g: DashDay[]) => `${fmtDM(g[0].day)}–${fmtDM(g[g.length - 1].day)}`;
  if (open !== null && weeks[open])
    return (
      <div>
        <button type="button" className="v-link v-desk-back" onClick={() => setOpen(null)}>
          {Svg.back} 4 weeks
        </button>
        <WeekDesk d={d} days={weeks[open]} title={span(weeks[open])} />
      </div>
    );
  const names = d.days.map((x) => x.day);
  const sleep = along(d, "sleep", names);
  const labels = names.map((x) => String(Number(x.slice(8))));
  const top = Math.max(1, t.kcal ?? 0, ...d.days.map((x) => x.eatenKcal ?? 0)) * 1.08;
  const on = (g: DashDay[]) => (t.kcal === null ? null : g.filter((x) => x.eatenKcal !== null && x.eatenKcal <= t.kcal!).length);
  const logged = (g: DashDay[]) => g.filter((x) => x.eatenKcal !== null).length;
  const allOn = on(d.days);
  const bal = mean(d.days.map((x) => (x.eatenKcal !== null && x.burnedKcal !== null ? x.eatenKcal - x.burnedKcal : null)));
  return (
    <div className="v-desk">
      <div className="v-desk-sum">
        <span className="v-desk-big">{dash(d.eaten.avg)}</span>
        <span className="v-muted">
          kcal a day{bal !== null ? ` · balance ${signed(bal)} a day` : ""}
          {allOn !== null ? ` · ${allOn} of ${d.days.length} days on target` : ""}
        </span>
      </div>
      <div className="v-desk-weeks">
        {weeks.map((g, i) => {
          const b = mean(g.map((x) => (x.eatenKcal !== null && x.burnedKcal !== null ? x.eatenKcal - x.burnedKcal : null)));
          const n = on(g);
          return (
            <button key={g[0].day} type="button" className="v-desk-weekcard" aria-label={`${span(g)}, open its days`} onClick={() => setOpen(i)}>
              <b className="v-desk-name">{span(g)}</b>
              <span className="v-muted v-small">{n === null ? `${logged(g)} days logged` : `${n} of ${logged(g)} days on target`}</span>
              <span className="v-desk-minibars" aria-hidden>
                {g.map((x) => (
                  <i
                    key={x.day}
                    style={{
                      height: `${((x.eatenKcal ?? 0) / top) * 100}%`,
                      background: x.eatenKcal === null ? "var(--v-track)" : t.kcal !== null && x.eatenKcal > t.kcal ? "var(--v-over)" : "var(--v-food)",
                    }}
                  />
                ))}
                {t.kcal !== null && <em style={{ bottom: `${(t.kcal / top) * 100}%` }} />}
              </span>
              <span className="v-desk-stats v-desk-stats-2">
                <Stat name="Eaten" value={dash(mean(g.map((x) => x.eatenKcal)))} sub="a day" />
                <Stat name="Balance" value={b === null ? "–" : signed(b)} sub="a day" />
                <Stat name="Steps" value={dash(mean(g.map((x) => x.steps)))} sub="a day" />
                <Stat
                  name="Sleep"
                  value={dash(
                    mean(
                      along(
                        d,
                        "sleep",
                        g.map((x) => x.day),
                      ),
                    ),
                    hm,
                  )}
                  sub="a night"
                />
              </span>
            </button>
          );
        })}
      </div>
      <div className="v-desk-two">
        <DeskCard title="Macros, a day">
          <Macros
            rows={[
              { name: "Protein", v: d.protein.avg, goal: t.protein },
              { name: "Carbs", v: d.carbs.avg, goal: t.carbs },
              { name: "Fat", v: d.fat.avg, goal: t.fat },
            ]}
          />
        </DeskCard>
        <DeskCard title="Tap a week">
          <p className="v-muted" style={{ margin: 0 }}>
            It opens day by day, like 7 days, with its own macros and watch numbers.
          </p>
        </DeskCard>
      </div>
      <div className="v-desk-row3">
        <DeskCard title="Eaten each day" note={t.kcal ? `target ${int(t.kcal)}` : "kcal"}>
          <DeskLine
            values={d.days.map((x) => x.eatenKcal)}
            labels={labels.filter((_, i) => i % 4 === 0)}
            names={d.days.map((x) => fmtShort(x.day))}
            fmt={(v) => `${int(v)} kcal`}
            label="Eaten each day"
            color="var(--v-food)"
            target={t.kcal}
          />
        </DeskCard>
        <DeskCard title="Steps" note="a day">
          <DeskBars values={d.days.map((x) => x.steps)} labels={labels.filter((_, i) => i % 4 === 0)} label="Steps each day" />
        </DeskCard>
        <DeskCard title="Sleep" note="hours">
          <DeskLine
            values={sleep.map((s) => (s === null ? null : s / 3600))}
            labels={labels.filter((_, i) => i % 4 === 0)}
            names={d.days.map((x) => fmtShort(x.day))}
            fmt={(v) => `${Math.floor(v)}h ${String(Math.round((v % 1) * 60)).padStart(2, "0")}m`}
            label="Sleep each night"
            color="var(--v-sleep)"
          />
        </DeskCard>
      </div>
    </div>
  );
}

// ---- Year C2 ----

const SEASONS = [
  { name: "Winter", months: ["01", "02", "03"] },
  { name: "Spring", months: ["04", "05", "06"] },
  { name: "Summer", months: ["07", "08", "09"] },
  { name: "Autumn", months: ["10", "11", "12"] },
];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function YearDesk({ d, db, from, to }: { d: Dashboard; db: SqlDriver; from: string; to: string }) {
  const [y, setY] = useState<YearSummary | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  useEffect(() => {
    const end = to > today() ? today() : to;
    void loadYearSummary(
      db,
      d.days.filter((x) => x.day >= from && x.day <= end),
      { from, to: end, stepsGoal: d.targets.steps ?? 8000, kcalTarget: d.targets.kcal },
    ).then(setY);
  }, [db, d, from, to]);
  const t = d.targets;
  const year = from.slice(0, 4);
  const inMonths = (ms: string[]) => d.days.filter((x) => ms.includes(x.day.slice(5, 7)) && x.day <= today());
  const onT = (xs: DashDay[]) => (t.kcal === null ? null : xs.filter((x) => x.eatenKcal !== null && x.eatenKcal <= t.kcal!).length);
  const byMonth = MON.map((_, i) => inMonths([String(i + 1).padStart(2, "0")]));
  const mEaten = byMonth.map((xs) => mean(xs.map((x) => x.eatenKcal)));
  const mSteps = byMonth.map((xs) => mean(xs.map((x) => x.steps)));
  const mOn = byMonth.map((xs) => onT(xs));
  const logged = d.days.filter((x) => x.eatenKcal !== null).length;
  const seasonOn = SEASONS.map((s) => onT(inMonths(s.months)) ?? 0);
  const best = seasonOn.some((n) => n > 0) ? SEASONS[seasonOn.indexOf(Math.max(...seasonOn))].name : null;
  const w = y?.weight ?? null;
  const headline = [w && `${w.lastKg - w.firstKg < 0 ? "−" : "+"}${Math.abs(w.lastKg - w.firstKg).toFixed(1)} kg`, y?.running && `${int(y.running.km)} km`]
    .filter(Boolean)
    .join(", ");
  const card = (name: string, sub: string, ms: string[], key: number | string, onPick?: () => void) => {
    const xs = inMonths(ms);
    const idx = ms.map((m) => Number(m) - 1);
    const inner = (
      <>
        <span className="v-desk-card-head">
          <b className="v-desk-name">{name}</b>
          <span className="v-muted v-small">{sub}</span>
        </span>
        <span className="v-desk-stats v-desk-stats-2">
          <Stat name="Eaten" value={dash(mean(xs.map((x) => x.eatenKcal)))} sub="kcal a day" />
          <Stat name="On target" value={onT(xs) === null ? "–" : `${onT(xs)} days`} />
          <Stat name="Steps" value={dash(mean(xs.map((x) => x.steps)))} sub="a day" />
          <Stat name="Workouts" value={int(xs.reduce((s, x) => s + x.workouts, 0))} />
        </span>
        {ms.length > 1 && (
          <>
            <DeskBars
              values={idx.map((i) => mEaten[i])}
              labels={idx.map((i) => MON[i])}
              label={`${name}: eaten a day, each month`}
              color="var(--v-food)"
              target={t.kcal}
              height={70}
            />
            <DeskBars values={idx.map((i) => mSteps[i])} labels={idx.map((i) => MON[i])} label={`${name}: steps a day, each month`} height={60} />
          </>
        )}
      </>
    );
    return onPick ? (
      <button key={key} type="button" className="v-desk-season" aria-label={`${name}, open its months`} onClick={onPick}>
        {inner}
      </button>
    ) : (
      <div key={key} className="v-desk-season">
        {inner}
      </div>
    );
  };
  const open = season === null ? null : SEASONS[season];
  return (
    <div className="v-desk">
      <section className="v-desk-hero" aria-label={`Your ${year} in Even`}>
        <div>
          <span>Your {year} in Even</span>
          <b>{headline || `${int(logged)} days logged`}</b>
        </div>
        <div className="v-desk-hero-stats">
          <Stat name="Days logged" value={int(logged)} />
          <Stat name="On target" value={y?.onTarget ? int(y.onTarget.days) : "–"} />
          <Stat name="Steps a day" value={y?.steps ? int(y.steps.perDay) : "–"} />
          <Stat name="Best season" value={best ?? "–"} />
        </div>
      </section>
      {open ? (
        <>
          <button type="button" className="v-link v-desk-back" onClick={() => setSeason(null)}>
            {Svg.back} {year}
          </button>
          <div className="v-desk-seasons v-desk-seasons-3">{open.months.map((m) => card(MON[Number(m) - 1], `${open.name} ${year}`, [m], m))}</div>
        </>
      ) : (
        <div className="v-desk-seasons">
          {SEASONS.map((s, i) => card(s.name, `${MON[Number(s.months[0]) - 1]}–${MON[Number(s.months[2]) - 1]}`, s.months, s.name, () => setSeason(i)))}
        </div>
      )}
      <div className="v-desk-row3">
        <DeskCard title="Eaten" note="kcal a day, each month">
          <DeskBars values={mEaten} labels={MON.map((m) => m[0])} label="Eaten a day, each month" color="var(--v-food)" target={t.kcal} />
        </DeskCard>
        <DeskCard title="Days on target" note="each month">
          <DeskBars values={mOn} labels={MON.map((m) => m[0])} label="Days on target, each month" color="var(--v-good)" />
        </DeskCard>
        <DeskCard title="Steps" note="a day, each month">
          <DeskBars values={mSteps} labels={MON.map((m) => m[0])} label="Steps a day, each month" target={t.steps} />
        </DeskCard>
      </div>
    </div>
  );
}
