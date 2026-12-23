import { useEffect, useState } from "react";
import { localDateTimeToMs } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import { deleteDrink, listDrinkTypes, logDrink, servingKcal, type DrinkType } from "../../domain/alcohol/alcohol";
import { deleteFood, logFood, logSavedMeal, relogFood, suggestions } from "../../domain/food/food";
import { mealForHour, type Candidate } from "../../domain/food/suggest";
import { timeZone, today } from "../../ui/common";
import { DateTimeSheet, fmtDM, fmtTime, fmtWeekday, int, Seg, Svg } from "../../ui/kit";

type Kind = "food" | "drink";
const pad2 = (n: number) => String(n).padStart(2, "0");
const hhmmNow = () => {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
/** The time a usual food is usually had: its last time of day, else now. */
const usualTime = (ms: number | null) => (ms === null ? hhmmNow() : fmtTime(ms));

/**
 * Add to a day (canvas, board FoodAdd): Food or Drink, a search over what is usually had, a tap adds
 * it at its usual time to the day being looked at, with Undo; not in the list, New food or New drink
 * opens the form, with the day and time on the shared clock and calendar.
 */
export function AddFood({ db, day, onDone }: { db: SqlDriver; day: string; onDone: (text: string, undo: () => Promise<void>) => void }) {
  const [kind, setKind] = useState<Kind>("food");
  const [q, setQ] = useState("");
  const [foods, setFoods] = useState<Candidate[]>([]);
  const [drinks, setDrinks] = useState<DrinkType[]>([]);
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [when, setWhen] = useState<{ day: string; time: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void suggestions(db, { timeZone: timeZone(), limit: 60 }).then(setFoods);
    void listDrinkTypes(db).then(setDrinks);
  }, [db]);
  const tz = timeZone();
  const msAt = (d: string, t: string) => localDateTimeToMs(d, t, tz).ms;
  const match = (name: string) => name.toLowerCase().includes(q.trim().toLowerCase());

  const addFood = async (c: Candidate) => {
    const atMs = msAt(day, usualTime(c.lastMs));
    const meal = mealForHour(Number(usualTime(c.lastMs).slice(0, 2)));
    const id = c.savedMealId
      ? await logSavedMeal(db, c.savedMealId, { atMs, meal, timeZone: tz })
      : c.lastEntryId
        ? await relogFood(db, c.lastEntryId, { atMs, meal, timeZone: tz })
        : await logFood(db, { name: c.name, meal, calories: c.calories, proteinG: c.proteinG, carbsG: null, fatG: null, atMs, timeZone: tz });
    onDone(`${c.name} added`, () => deleteFood(db, id));
  };
  const addDrink = async (t: DrinkType) => {
    const ids = await logDrink(db, { typeId: t.id, atMs: msAt(day, day === today() ? hhmmNow() : "20:00"), timeZone: tz });
    onDone(`${t.name} added`, async () => {
      for (const id of ids) await deleteDrink(db, id);
    });
  };
  const num = (k: string) => {
    const v = form?.[k]?.trim();
    return v ? Number(v.replace(",", ".")) : null;
  };
  const save = async () => {
    if (!form) return;
    setError(null);
    const w = when ?? { day, time: hhmmNow() };
    try {
      if (kind === "food") {
        const id = await logFood(db, {
          name: form.name ?? "",
          meal: mealForHour(Number(w.time.slice(0, 2))),
          calories: num("kcal"),
          proteinG: num("p"),
          carbsG: num("c"),
          fatG: num("f"),
          atMs: msAt(w.day, w.time),
          timeZone: tz,
        });
        onDone(`${form.name} added`, () => deleteFood(db, id));
      } else {
        const ids = await logDrink(db, {
          name: form.name ?? "",
          volumeMl: num("ml") ?? 330,
          abvPercent: num("abv") ?? 5,
          calories: num("kcal"),
          price: num("price"),
          atMs: msAt(w.day, w.time),
          timeZone: tz,
        });
        onDone(`${form.name} added`, async () => {
          for (const id of ids) await deleteDrink(db, id);
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add it");
    }
  };

  if (picking && form)
    return (
      <DateTimeSheet
        title="When"
        day={when?.day ?? day}
        time={when?.time ?? hhmmNow()}
        min="2000-01-01"
        max={today()}
        today={today()}
        onClose={() => setPicking(false)}
        onSave={(d, t) => {
          setWhen({ day: d, time: t });
          setPicking(false);
        }}
      />
    );

  const field = (k: string, label: string, span: number, mode: "text" | "decimal" = "decimal") => (
    <label key={k} className="v-add-field" style={{ gridColumn: `span ${span}` }}>
      {label}
      <input type="text" inputMode={mode} value={form?.[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
    </label>
  );
  const w = when ?? { day, time: hhmmNow() };
  return (
    <div>
      {!form && (
        <Seg
          label="What to add"
          items={[
            { id: "food", label: "Food" },
            { id: "drink", label: "Drink" },
          ]}
          value={kind}
          onChange={(k) => (setKind(k), setQ(""))}
        />
      )}
      {!form ? (
        <>
          <input
            className="v-input"
            style={{ marginTop: 10 }}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search what you usually have"
            placeholder={kind === "food" ? "Eggs, salad, yogurt" : "Beer, wine, gin"}
          />
          <ul className="v-add-list">
            {kind === "food"
              ? foods
                  .filter((c) => match(c.name))
                  .map((c) => (
                    <li key={c.key}>
                      <button type="button" onClick={() => void addFood(c)}>
                        <span style={{ minWidth: 0 }}>
                          <span className="v-ellipsis">{c.name}</span>
                          <span className="v-muted" style={{ display: "block", fontSize: 12 }}>
                            {c.uses > 1 ? `${c.uses} times` : "Once"}
                            {c.lastMs ? `, usually ${usualTime(c.lastMs)}` : ""}
                          </span>
                        </span>
                        <b>{c.calories === null ? "–" : int(c.calories)}</b>
                        {Svg.plus}
                      </button>
                    </li>
                  ))
              : drinks
                  .filter((t) => match(t.name))
                  .map((t) => (
                    <li key={t.id}>
                      <button type="button" onClick={() => void addDrink(t)}>
                        <span style={{ minWidth: 0 }}>
                          <span className="v-ellipsis">{t.name}</span>
                          <span className="v-muted" style={{ display: "block", fontSize: 12 }}>
                            {t.volumeMl} ml, {t.abvPercent}%
                          </span>
                        </span>
                        <b>{int(servingKcal(t))}</b>
                        {Svg.plus}
                      </button>
                    </li>
                  ))}
          </ul>
          <button type="button" className="v-btn-2 v-wide" style={{ marginTop: 12 }} onClick={() => setForm({ name: q.trim() })}>
            {kind === "food" ? "New food" : "New drink"}
          </button>
        </>
      ) : (
        <>
          <div className="v-add-form">
            {field("name", "Name", 6, "text")}
            {kind === "food" ? (
              <>
                {field("kcal", "kcal", 3)}
                {field("p", "Protein, g", 3)}
                {field("c", "Carbs, g", 3)}
                {field("f", "Fat, g", 3)}
              </>
            ) : (
              <>
                {field("kcal", "kcal", 3)}
                {field("price", "Price, €", 3)}
                {field("ml", "ml", 3)}
                {field("abv", "Alcohol, %", 3)}
              </>
            )}
            <div className="v-add-field" style={{ gridColumn: "span 6" }}>
              When
              <button type="button" className="v-when" style={{ margin: "4px 0 0" }} aria-label={`Change when, ${w.time}`} onClick={() => setPicking(true)}>
                <span>
                  {fmtWeekday(w.day)} {fmtDM(w.day)}, {w.time}
                </span>
                {Svg.clock}
              </button>
            </div>
          </div>
          {error && (
            <p role="alert" style={{ color: "var(--v-danger)" }}>
              {error}
            </p>
          )}
          <button type="button" className="v-btn v-wide" style={{ marginTop: 16 }} onClick={() => void save()}>
            {kind === "food" ? "Add food" : "Add drink"}
          </button>
        </>
      )}
    </div>
  );
}
