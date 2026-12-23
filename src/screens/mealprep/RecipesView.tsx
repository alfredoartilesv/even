import { useCallback, useEffect, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import { DEFAULT_MEAL_PREP, deleteBatch, deleteMealPrep, listMealPreps, logBatch, saveMealPrep, type MealPrep } from "../../domain/mealprep/mealPrep";
import { formatQuantity } from "../../domain/mealprep/shopping";
import { addRecipeAsList } from "../../domain/mealprep/lists";
import { failed, timeZone } from "../../ui/common";
import { int, Sheet, Svg, useSay } from "../../ui/kit";
import { recipeColor } from "./ReadyView";

interface Props {
  db: SqlDriver;
  version: number;
  onChanged: () => void;
  onShopping: () => void;
  onStock: () => void;
}

/** "I cooked it" keeps this many in the fridge and freezes the rest; Change moves the split. */
const FRIDGE_FIRST = 4;

/**
 * Meal prep > Recipes (canvas, boards PrepRecipes, PrepRecipe, PrepNew, PrepNew2): each recipe with
 * its colour and what a portion holds; a tap opens it, with Change, Delete, how long it keeps, the
 * ingredients for a batch, Add to shopping and I cooked it. Add a recipe takes two steps: the
 * recipe, then its ingredients.
 */
export function RecipesView({ db, version, onChanged, onShopping, onStock }: Props) {
  const say = useSay();
  const [preps, setPreps] = useState<MealPrep[] | null>(null);
  const [open, setOpen] = useState<MealPrep | null>(null);
  const [form, setForm] = useState<MealPrep | "new" | null>(null);
  const [split, setSplit] = useState<{ batchId: string; prep: MealPrep; fridge: number } | null>(null);
  const load = useCallback(async () => setPreps(await listMealPreps(db)), [db]);
  useEffect(() => {
    void load();
  }, [load, version]);
  const changed = () => {
    void load();
    onChanged();
  };
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      say(failed(err, "mealprep")?.text ?? "That did not work");
    }
  };

  const cook = (p: MealPrep) =>
    run(async () => {
      const fridge = Math.min(p.portions, FRIDGE_FIRST);
      const batchId = await logBatch(db, { mealPrepId: p.id, portions: p.portions, frozen: p.portions - fridge, timeZone: timeZone() });
      setOpen(null);
      changed();
      onStock();
      say(
        `${fridge} in the fridge${p.portions > fridge ? `, ${p.portions - fridge} frozen` : ""}`,
        async () => {
          await deleteBatch(db, batchId);
          changed();
        },
        { label: "Change", run: () => setSplit({ batchId, prep: p, fridge }) },
      );
    });

  if (!preps) return null;
  if (form)
    return (
      <RecipeForm
        db={db}
        prep={form === "new" ? null : form}
        onDone={(text, undo) => (setForm(null), changed(), say(text, undo))}
        onBack={() => setForm(null)}
      />
    );
  return (
    <section aria-label="Recipes">
      <ul className="v-list" style={{ marginTop: 8 }}>
        {preps.map((p, i) => (
          <li key={p.id}>
            <button type="button" className="v-recipe-card" onClick={() => setOpen(p)}>
              <span className="v-recipe-title">
                <i style={{ background: recipeColor(i).bg }} />
                {p.name}
              </span>
              <span className="v-recipe-figs">
                {(
                  [
                    ["Calories", p.calories, ""],
                    ["Protein", p.proteinG, " g"],
                    ["Carbs", p.carbsG, " g"],
                    ["Fat", p.fatG, " g"],
                  ] as const
                ).map(([n, v, u]) => (
                  <span key={n}>
                    <span className="v-muted" style={{ display: "block", fontSize: 11 }}>
                      {n}
                    </span>
                    {v === null ? "–" : `${int(v)}${u}`}
                  </span>
                ))}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="v-btn-2 v-wide" style={{ marginTop: 12 }} onClick={() => setForm("new")}>
        Add a recipe
      </button>

      {open && (
        <Sheet title={open.name} onClose={() => setOpen(null)}>
          <div style={{ display: "flex", gap: 16, marginTop: -2 }}>
            <button type="button" className="v-link" style={{ textDecoration: "underline" }} onClick={() => (setForm(open), setOpen(null))}>
              Change
            </button>
            <button
              type="button"
              className="v-link"
              style={{ textDecoration: "underline" }}
              onClick={() =>
                run(async () => {
                  const was = open;
                  await deleteMealPrep(db, was.id);
                  setOpen(null);
                  changed();
                  say(`${was.name} deleted`, async () => {
                    const { id: _id, ...rest } = was;
                    void _id;
                    await saveMealPrep(db, { ...rest, ingredients: was.ingredients.map(({ id: _i, ...x }) => (void _i, x)) });
                    changed();
                  });
                })
              }
            >
              Delete
            </button>
          </div>
          <div className="v-portion-figs">
            {(
              [
                ["Calories", open.calories, ""],
                ["Protein", open.proteinG, " g"],
                ["Carbs", open.carbsG, " g"],
                ["Fat", open.fatG, " g"],
              ] as const
            ).map(([n, v, u]) => (
              <div key={n}>
                <div className="v-muted" style={{ fontSize: 12 }}>
                  {n}
                </div>
                <b style={{ fontSize: 16 }}>{v === null ? "–" : `${int(v)}${u}`}</b>
              </div>
            ))}
          </div>
          <p className="v-muted v-small" style={{ margin: "10px 0 0" }}>
            Fridge {open.fridgeDays} days, freezer {open.freezerDays}. Thaws in {open.thawHours} h.
          </p>
          {open.ingredients.length > 0 && (
            <>
              <h3 className="v-h2" style={{ margin: "14px 0 4px" }}>
                For {open.portions} portions
              </h3>
              <ul className="v-list">
                {open.ingredients.map((g) => (
                  <li key={g.id} className="v-ingredient">
                    <span>{g.name}</span>
                    <span>{g.quantity === null ? "" : formatQuantity(g.quantity, g.unit)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="v-btns" style={{ marginTop: 14 }}>
            <button
              type="button"
              className="v-btn-2"
              onClick={() =>
                run(async () => {
                  await addRecipeAsList(db, open.id);
                  setOpen(null);
                  changed();
                  onShopping();
                  say("Added to a shopping list");
                })
              }
            >
              Add to shopping
            </button>
            <button type="button" className="v-btn" onClick={() => void cook(open)}>
              I cooked it
            </button>
          </div>
        </Sheet>
      )}

      {split && (
        <Sheet title="Where do the portions go?" onClose={() => setSplit(null)}>
          <p className="v-muted" style={{ margin: "0 0 10px" }}>
            {split.fridge} in the fridge, {split.prep.portions - split.fridge} frozen
          </p>
          <input
            type="range"
            className="v-split-range"
            min={0}
            max={split.prep.portions}
            value={split.fridge}
            aria-label="Portions in the fridge"
            onChange={(e) => setSplit({ ...split, fridge: Number(e.target.value) })}
          />
          <button
            type="button"
            className="v-btn v-wide"
            style={{ marginTop: 14 }}
            onClick={() =>
              run(async () => {
                await deleteBatch(db, split.batchId);
                await logBatch(db, {
                  mealPrepId: split.prep.id,
                  portions: split.prep.portions,
                  frozen: split.prep.portions - split.fridge,
                  timeZone: timeZone(),
                });
                setSplit(null);
                changed();
                say(`${split.fridge} in the fridge, ${split.prep.portions - split.fridge} frozen`);
              })
            }
          >
            Save
          </button>
        </Sheet>
      )}
    </section>
  );
}

type Row = { name: string; amount: string };
const parseAmount = (s: string): { quantity: number | null; unit: string | null } => {
  const m = /^\s*([\d.,]+)\s*(.*)$/.exec(s);
  if (!m) return { quantity: null, unit: s.trim() || null };
  return { quantity: Number(m[1].replace(",", ".")), unit: m[2].trim() || null };
};

/** New recipe in two steps (1 of 2: the recipe; 2 of 2: its ingredients), also to change one. */
function RecipeForm({
  db,
  prep,
  onDone,
  onBack,
}: {
  db: SqlDriver;
  prep: MealPrep | null;
  onDone: (text: string, undo?: () => Promise<void>) => void;
  onBack: () => void;
}) {
  const base = prep ?? { ...DEFAULT_MEAL_PREP, id: "", name: "", ingredients: [] };
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState(base.name);
  const [m, setM] = useState({ kcal: base.calories, p: base.proteinG, c: base.carbsG, f: base.fatG });
  const [portions, setPortions] = useState(base.portions);
  const [fridge, setFridge] = useState(base.fridgeDays);
  const [freezer, setFreezer] = useState(base.freezerDays);
  const [rows, setRows] = useState<Row[]>(
    base.ingredients.length
      ? base.ingredients.map((g) => ({ name: g.name, amount: g.quantity === null ? (g.unit ?? "") : formatQuantity(g.quantity, g.unit) }))
      : [{ name: "", amount: "" }],
  );
  const [notes, setNotes] = useState(base.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const num = (v: number | null) => (v === null ? "" : String(v));
  const toNum = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
  const stepper = (label: string, v: number, set: (n: number) => void, unit: string, by = 1, min = 1) => (
    <div className="v-form-step">
      <span>{label}</span>
      <span className="v-form-step-ctl">
        <button type="button" className="v-btn-2" aria-label={`${label}, less`} onClick={() => set(Math.max(min, v - by))}>
          −
        </button>
        <b>
          {v}
          {unit}
        </b>
        <button type="button" className="v-btn-2" aria-label={`${label}, more`} onClick={() => set(v + by)}>
          +
        </button>
      </span>
    </div>
  );
  const save = async () => {
    setError(null);
    try {
      const id = await saveMealPrep(db, {
        ...(prep ? { id: prep.id } : {}),
        name,
        portions,
        fridgeDays: fridge,
        freezerDays: freezer,
        thawHours: base.thawHours,
        calories: m.kcal,
        proteinG: m.p,
        carbsG: m.c,
        fatG: m.f,
        notes: notes.trim() || null,
        tags: base.tags,
        ingredients: rows.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), ...parseAmount(r.amount) })),
      });
      onDone(prep ? "Recipe saved" : "Recipe added", prep ? undefined : () => deleteMealPrep(db, id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the recipe");
    }
  };
  return (
    <section aria-label={step === 1 ? "New recipe" : "Ingredients"} className="v-recipe-form">
      <div className="v-head">
        <button type="button" className="v-icon-btn" aria-label="Back" style={{ marginLeft: -10 }} onClick={() => (step === 2 ? setStep(1) : onBack())}>
          {Svg.back}
        </button>
        <h2 className="v-h2" style={{ flex: 1, margin: 0, fontSize: 20 }}>
          {step === 1 ? (prep ? "Change recipe" : "New recipe") : "Ingredients"}
        </h2>
        <span className="v-muted v-small">{step} of 2</span>
      </div>
      {step === 1 ? (
        <>
          <label className="v-add-field" style={{ marginTop: 12 }}>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <h3 className="v-h2" style={{ margin: "16px 0 0" }}>
            One portion
          </h3>
          <div className="v-add-form" style={{ marginTop: 6 }}>
            {(
              [
                ["kcal", "Calories"],
                ["p", "Protein, g"],
                ["c", "Carbs, g"],
                ["f", "Fat, g"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="v-add-field" style={{ gridColumn: "span 3" }}>
                {label}
                <input inputMode="decimal" value={num(m[k])} onChange={(e) => setM({ ...m, [k]: toNum(e.target.value) })} />
              </label>
            ))}
          </div>
          <h3 className="v-h2" style={{ margin: "16px 0 4px" }}>
            How many and how long
          </h3>
          {stepper("Portions", portions, setPortions, "")}
          {stepper("In the fridge", fridge, setFridge, " days")}
          {stepper("In the freezer", freezer, setFreezer, " days", 10, 0)}
          {error && (
            <p role="alert" style={{ color: "var(--v-danger)" }}>
              {error}
            </p>
          )}
          <button type="button" className="v-btn v-wide" style={{ marginTop: 16 }} disabled={!name.trim()} onClick={() => setStep(2)}>
            Next
          </button>
        </>
      ) : (
        <>
          <h3 className="v-h2" style={{ margin: "12px 0 6px" }}>
            For {portions} portions
          </h3>
          {rows.map((r, i) => (
            <div key={i} className="v-ingredient-row">
              <input
                className="v-input"
                aria-label="Ingredient"
                placeholder="Ingredient"
                value={r.name}
                onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
              />
              <input
                className="v-input"
                aria-label="Amount"
                placeholder="400 g"
                value={r.amount}
                onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
              />
              <button
                type="button"
                className="v-icon-btn"
                aria-label={`Remove ${r.name || "this ingredient"}`}
                onClick={() => setRows(rows.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </div>
          ))}
          <button type="button" className="v-link" style={{ fontWeight: 600, minHeight: 44 }} onClick={() => setRows([...rows, { name: "", amount: "" }])}>
            Add ingredient
          </button>
          <label className="v-add-field" style={{ marginTop: 10 }}>
            Steps, if you want
            <textarea
              className="v-input"
              style={{ minHeight: 100, paddingTop: 10 }}
              placeholder="How you make it"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" style={{ color: "var(--v-danger)" }}>
              {error}
            </p>
          )}
          <button type="button" className="v-btn v-wide" style={{ marginTop: 16 }} onClick={() => void save()}>
            Save recipe
          </button>
        </>
      )}
    </section>
  );
}
