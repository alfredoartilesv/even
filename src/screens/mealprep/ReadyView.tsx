import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { SqlDriver } from "../../db/driver";
import { addMove, eatPortions, listMealPreps, loadStock, undoMove, type MealPrep, type StockEntry } from "../../domain/mealprep/mealPrep";
import { addRecipeAsList } from "../../domain/mealprep/lists";
import type { FivePlan, PlanCell, PlanMeal, SparePortion } from "../../domain/mealprep/plan";
import { loadFivePlan, moveMeal, setSlot } from "../../domain/mealprep/planStore";
import { nutritionRange, getNutritionTargets } from "../../domain/food/food";
import { listDrinks } from "../../domain/alcohol/alcohol";
import { failed, timeZone, today } from "../../ui/common";
import { fmtWeekday, int, Sheet, Svg, useSay } from "../../ui/kit";

interface Props {
  db: SqlDriver;
  version: number;
  onChanged: () => void;
  onRecipes: () => void;
  onShopping: () => void;
}

/** A portion the sheet is about: on a meal of the plan, or in Spare. */
type Open = { batchId: string; frozen: boolean; cell: PlanCell | null };

const MEAL_WORD: Record<PlanMeal, string> = { lunch: "Lunch", dinner: "Dinner" };
const dayWord = (day: string, now: string) => (day === now ? "Today" : fmtWeekday(day));

/**
 * Meal prep > Ready (2.0, board Prep, P3 Plan): lunch and dinner for five days. The portion that
 * spoils first goes first, frozen ones fill the rest with the day to take them out. Tap a free
 * meal to fill it, tap a planned one for the portion, drag one onto another day to move it.
 * Portions with no meal are in Spare. Every change has Undo.
 */
export function ReadyView({ db, version, onChanged, onRecipes, onShopping }: Props) {
  const say = useSay();
  const now = today();
  const [plan, setPlan] = useState<FivePlan | null>(null);
  const [stock, setStock] = useState<StockEntry[]>([]);
  const [preps, setPreps] = useState<MealPrep[]>([]);
  const [open, setOpen] = useState<Open | null>(null);
  const [picking, setPicking] = useState<PlanCell | null>(null);
  const [local, setLocal] = useState(0);
  const drag = useRef<{ cell: PlanCell; x: number; y: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p, s, r] = await Promise.all([loadFivePlan(db, { today: now, nowMs: Date.now(), timeZone: timeZone() }), loadStock(db), listMealPreps(db)]);
    setPlan(p);
    setStock(s);
    setPreps(r);
  }, [db, now]);
  useEffect(() => {
    void load();
  }, [load, version, local]);
  const changed = () => {
    setLocal((x) => x + 1);
    onChanged();
  };
  /** Run a change, reload, and offer its undo. */
  const act = async (text: string, fn: () => Promise<(() => Promise<unknown>) | null>) => {
    try {
      const undo = await fn();
      changed();
      say(
        text,
        undo
          ? async () => {
              await undo();
              changed();
            }
          : undefined,
      );
    } catch (err) {
      say(failed(err, "mealprep")?.text ?? "That did not work");
    }
  };

  if (!plan) return null;
  const recipeOf = (batchId: string) => preps.find((p) => p.id === stock.find((s) => s.batch.id === batchId)?.batch.mealPrepId) ?? null;
  const key = (c: PlanCell) => `${c.day}:${c.meal}`;

  function tap(c: PlanCell) {
    if (c.kind === "planned" && c.batchId) setOpen({ batchId: c.batchId, frozen: c.frozen, cell: c });
    else if (c.kind === "free")
      void act("Filled", async () => {
        const prev = await setSlot(db, c.day, c.meal, null);
        return () => setSlot(db, c.day, c.meal, prev);
      });
    else if (c.kind === "empty") {
      if (plan!.spare.length) setPicking(c);
      else say("Nothing ready for this meal");
    }
  }

  // Drag a planned meal onto another: pointer events, so it works with a finger and a mouse.
  const down = (c: PlanCell) => (e: ReactPointerEvent) => {
    if (c.kind !== "planned") return;
    drag.current = { cell: c, x: e.clientX, y: e.clientY, moved: false };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.moved || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 12) return;
    d.moved = true;
    setDragging(key(d.cell));
  };
  const up = (c: PlanCell) => (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDragging(null);
    if (!d?.moved) return tap(c);
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-slot]");
    const [day, meal] = (el?.dataset.slot ?? "").split(":") as [string, PlanMeal];
    if (!day || (day === d.cell.day && meal === d.cell.meal)) return;
    void act(`Moved to ${dayWord(day, now).toLowerCase()} ${meal}`, () => moveMeal(db, plan!, d.cell, { day, meal }));
  };

  const tonight = plan.thaw.filter((t) => t.day === now);
  const left = (p: MealPrep) => stock.filter((s) => s.batch.mealPrepId === p.id).reduce((n, s) => n + s.left, 0);
  const cookNext = [...preps].sort((a, b) => left(a) - left(b))[0] ?? null;
  const emptyFrom = plan.cells.find((c) => c.kind === "empty");

  return (
    <div className="v-ready">
      {tonight.map((t) => (
        <div
          key={`${t.batchId}:${t.forDay}`}
          className="v-card v-quiet"
          role="status"
          style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 12 }}
        >
          <span className="v-snow">{Svg.snow}</span>
          <span>
            {t.late ? "Now" : "Tonight"}: take {t.portions} {t.name.toLowerCase()} out of the freezer for {dayWord(t.forDay, now).toLowerCase()}.
          </span>
        </div>
      ))}

      <section aria-label="The next five days" className="v-section v-plan" onPointerMove={move}>
        <div className="v-plan-day" aria-hidden>
          <span />
          <span className="v-muted v-small">Lunch</span>
          <span className="v-muted v-small">Dinner</span>
        </div>
        {plan.days.map((day) => (
          <div key={day} className="v-plan-day">
            <span>{dayWord(day, now)}</span>
            {plan.cells
              .filter((c) => c.day === day)
              .map((c) => (
                <button
                  key={key(c)}
                  type="button"
                  data-slot={key(c)}
                  className={`v-meal${c.kind === "planned" ? " v-filled" : ""}${c.kind === "free" || c.kind === "empty" ? " v-free" : ""}`}
                  style={{ opacity: dragging === key(c) ? 0.4 : 1, touchAction: c.kind === "planned" ? "none" : undefined }}
                  aria-label={`${dayWord(day, now)} ${c.meal}: ${cellText(c)}`}
                  onPointerDown={down(c)}
                  onPointerUp={up(c)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), tap(c))}
                >
                  <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {c.frozen && <span className="v-snow">{Svg.snow} </span>}
                    {c.kind === "planned" ? c.name : c.kind === "eaten" ? "Eaten" : c.kind === "free" ? "Free" : "–"}
                  </span>
                  {c.kind === "planned" && (
                    <span className="v-muted" style={{ fontSize: 12 }}>
                      {c.frozen ? (c.late ? "Thaw now" : `Thaw ${dayWord(c.thawDay!, now).toLowerCase()}`) : c.eatBy === c.day ? "Last day" : ""}
                    </span>
                  )}
                </button>
              ))}
          </div>
        ))}
        <p className="v-muted v-small" style={{ margin: "4px 0 0" }}>
          Hold and drag a meal to move it.
        </p>
      </section>

      <div className="v-cols">
        {plan.spare.length > 0 && (
          <section aria-label="Spare" className="v-section v-col">
            <h2 className="v-h2">Spare</h2>
            <ul className="v-list">
              {plan.spare.map((s) => (
                <li key={`${s.batchId}:${s.frozen}`}>
                  <button
                    type="button"
                    className="v-list-btn"
                    style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}
                    onClick={() => setOpen({ batchId: s.batchId, frozen: s.frozen, cell: null })}
                  >
                    <span>
                      {s.frozen && <span className="v-snow">{Svg.snow} </span>}
                      {s.name}
                    </span>
                    <b>{s.portions}</b>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-label="Cook next" className="v-section v-col">
          <h2 className="v-h2">Cook next</h2>
          {cookNext ? (
            <>
              <p style={{ margin: "0 0 12px" }}>
                {cookNext.name}
                {emptyFrom ? <span className="v-muted"> · the plan runs out {dayWord(emptyFrom.day, now).toLowerCase()}</span> : null}
              </p>
              <div className="v-btns" style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className="v-btn"
                  onClick={() =>
                    void act("Added to a shopping list", async () => {
                      await addRecipeAsList(db, cookNext.id);
                      return null;
                    }).then(onShopping)
                  }
                >
                  Add to shopping
                </button>
                <button type="button" className="v-btn-2" onClick={onRecipes}>
                  Recipes
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="v-btn" onClick={onRecipes}>
              Add a recipe
            </button>
          )}
        </section>
      </div>

      {open && (
        <PortionSheet
          db={db}
          open={open}
          recipe={recipeOf(open.batchId)}
          onClose={() => setOpen(null)}
          act={(text, fn) => {
            setOpen(null);
            void act(text, fn);
          }}
        />
      )}
      {picking && (
        <Sheet title={`${dayWord(picking.day, now)}, ${MEAL_WORD[picking.meal].toLowerCase()}`} onClose={() => setPicking(null)}>
          <ul className="v-list">
            {plan.spare.map((s: SparePortion) => (
              <li key={`${s.batchId}:${s.frozen}`}>
                <button
                  type="button"
                  className="v-list-btn"
                  style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}
                  onClick={() => {
                    const c = picking;
                    setPicking(null);
                    void act("Planned", async () => {
                      const prev = await setSlot(db, c.day, c.meal, { state: "pinned", batchId: s.batchId });
                      return () => setSlot(db, c.day, c.meal, prev);
                    });
                  }}
                >
                  <span>
                    {s.frozen && <span className="v-snow">{Svg.snow} </span>}
                    {s.name}
                  </span>
                  <b>{s.portions}</b>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </div>
  );
}

function cellText(c: PlanCell): string {
  if (c.kind === "planned") return `${c.name}${c.frozen ? ", frozen" : ""}`;
  return c.kind === "eaten" ? "eaten" : c.kind === "free" ? "free, tap to fill" : "nothing planned";
}

/**
 * A portion: where it is first (Frozen, In the fridge), its macros and what it leaves for today,
 * then I ate it (also in Food), Freeze or Thaw, Throw away, and Leave free for a planned meal.
 */
function PortionSheet({
  db,
  open,
  recipe,
  onClose,
  act,
}: {
  db: SqlDriver;
  open: Open;
  recipe: MealPrep | null;
  onClose: () => void;
  act: (text: string, fn: () => Promise<(() => Promise<unknown>) | null>) => void;
}) {
  const [leaves, setLeaves] = useState<number | null>(null);
  useEffect(() => {
    const d = today();
    void Promise.all([nutritionRange(db, d, d), listDrinks(db, d, d), getNutritionTargets(db)]).then(([n, drinks, t]) => {
      if (t.calories === null || !recipe?.calories) return;
      const eaten = (n[0]?.calories ?? 0) + drinks.reduce((s, x) => s + x.kcal, 0);
      setLeaves(t.calories - eaten - recipe.calories);
    });
  }, [db, recipe]);
  const tz = timeZone();
  const moveAndUndo = (kind: "freeze" | "thaw" | "discard") => async () => {
    const id = await addMove(db, { batchId: open.batchId, kind, fromLoc: open.frozen ? "freezer" : "fridge", portions: 1, timeZone: tz });
    return () => undoMove(db, id);
  };
  const c = open.cell;
  return (
    <Sheet title={recipe?.name ?? "Portion"} onClose={onClose}>
      <p style={{ margin: "0 0 8px", fontWeight: 600 }}>
        {open.frozen ? (
          <>
            <span className="v-snow">{Svg.snow}</span> Frozen
          </>
        ) : (
          "In the fridge"
        )}
      </p>
      {recipe && (
        <p className="v-muted" style={{ margin: "0 0 4px" }}>
          {recipe.calories === null ? "–" : int(recipe.calories)} kcal · P {int(recipe.proteinG ?? 0)} · C {int(recipe.carbsG ?? 0)} · F {int(recipe.fatG ?? 0)}{" "}
          g
        </p>
      )}
      {leaves !== null && (
        <p className="v-muted v-small" style={{ margin: 0 }}>
          {leaves >= 0 ? `Leaves ${int(leaves)} kcal for today` : `${int(-leaves)} kcal over today`}
        </p>
      )}
      <div className="v-btns">
        {!open.frozen && (
          <button
            type="button"
            className="v-btn"
            onClick={() =>
              act("Eaten, and in Food", async () => {
                const foodId = await eatPortions(db, { batchId: open.batchId, portions: 1, timeZone: tz });
                const [m] = await db.all<{ id: string }>("SELECT id FROM meal_prep_moves WHERE food_entry_id = ?", [foodId]);
                return () => undoMove(db, m.id);
              })
            }
          >
            I ate it
          </button>
        )}
        <button
          type="button"
          className="v-btn-2"
          onClick={() => act(open.frozen ? "Out of the freezer" : "Frozen", moveAndUndo(open.frozen ? "thaw" : "freeze"))}
        >
          {open.frozen ? "Thaw" : "Freeze"}
        </button>
      </div>
      <div className="v-btns" style={{ marginTop: 10 }}>
        {c && (
          <button
            type="button"
            className="v-btn-2"
            onClick={() =>
              act("Left free", async () => {
                const prev = await setSlot(db, c.day, c.meal, { state: "free", batchId: null });
                return () => setSlot(db, c.day, c.meal, prev);
              })
            }
          >
            Leave free
          </button>
        )}
        <button type="button" className="v-btn-2 v-danger" onClick={() => act("Thrown away", moveAndUndo("discard"))}>
          Throw away
        </button>
      </div>
    </Sheet>
  );
}
