import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { SqlDriver } from "../../db/driver";
import { addDays } from "../../core/tz";
import {
  addMove,
  eatPortions,
  getThawedDays,
  listMealPreps,
  loadStock,
  setThawedDays,
  undoMove,
  type MealPrep,
  type StockEntry,
} from "../../domain/mealprep/mealPrep";
import { addRecipeAsList, listItems, listLists } from "../../domain/mealprep/lists";
import { formatQuantity, setShoppingChecked, type ShoppingItem } from "../../domain/mealprep/shopping";
import type { FivePlan, PlanCell, PlanMeal, SparePortion } from "../../domain/mealprep/plan";
import { loadFivePlan, moveMeal, setSlot } from "../../domain/mealprep/planStore";
import { nutritionRange, getNutritionTargets } from "../../domain/food/food";
import { listDrinks } from "../../domain/alcohol/alcohol";
import { failed, timeZone, today } from "../../ui/common";
import { fmtDM, fmtWeekday, int, Sheet, Svg, useSay } from "../../ui/kit";
import { DeskBars, DeskCard, DeskLine } from "../../ui/desk";
import { Stepper } from "../../ui/controls";

interface Props {
  db: SqlDriver;
  version: number;
  onChanged: () => void;
  onRecipes: () => void;
  onShopping: () => void;
  /** On a computer (useDesk): the web canvas's Ready A, with stock, cook next, the list and three charts under the plan. */
  desk?: boolean;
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
export function ReadyView({ db, version, onChanged, onRecipes, onShopping, desk = false }: Props) {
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
  const [shop, setShop] = useState<{ id: string | null; name: string; items: ShoppingItem[] } | null>(null);

  const load = useCallback(async () => {
    const [p, s, r] = await Promise.all([loadFivePlan(db, { today: now, nowMs: Date.now(), timeZone: timeZone() }), loadStock(db), listMealPreps(db)]);
    setPlan(p);
    setStock(s);
    setPreps(r);
    if (!desk) return;
    // The list with most to buy, for the Weekly shop card.
    const lists = await listLists(db);
    const l = [...lists].sort((a, b) => b.open - a.open)[0];
    setShop(l ? { id: l.id, name: l.name, items: await listItems(db, l.id) } : null);
  }, [db, now, desk]);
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
    void act(`Moved to ${day === now ? "today" : dayWord(day, now)} ${meal}`, () => moveMeal(db, plan!, d.cell, { day, meal }));
  };

  const tonight = plan.thaw.filter((t) => t.day === now);
  const left = (p: MealPrep) => stock.filter((s) => s.batch.mealPrepId === p.id).reduce((n, s) => n + s.left, 0);
  const cookNext = [...preps].sort((a, b) => left(a) - left(b))[0] ?? null;
  const emptyFrom = plan.cells.find((c) => c.kind === "empty");
  const planned = plan.cells.filter((c) => c.kind === "planned").length;
  const ready = stock.reduce((n, s) => n + s.left, 0);
  const hour = new Date().getHours();
  // Each recipe keeps one colour across the plan, Spare and Recipes (the canvas's blocks).
  const colorOf = (batchId: string | null) => recipeColor(preps.findIndex((p) => p.id === stock.find((s) => s.batch.id === batchId)?.batch.mealPrepId));
  const kcalOf = (batchId: string | null) => (batchId ? recipeOf(batchId)?.calories : null) ?? null;
  const dayLabel = (day: string) => (day === now ? "Today" : `${fmtWeekday(day)} ${Number(day.slice(8))}`);

  const runsOut = (d: string) => (d === now ? "today" : dayLabel(d));
  const free = plan.cells.filter((c) => c.kind === "free").length;
  const addCookNext = (p: MealPrep) =>
    void act("Added to a shopping list", async () => {
      await addRecipeAsList(db, p.id);
      return null;
    }).then(onShopping);
  // What the plan brings each of the five days, and the portions left at the end of each.
  const perDay = plan.days.map((d) => plan.cells.filter((c) => c.day === d && c.kind === "planned").map((c) => recipeOf(c.batchId!)));
  const sumOf = (k: "calories" | "proteinG") => perDay.map((rs) => (rs.length ? rs.reduce((a, r) => a + (r?.[k] ?? 0), 0) : null));
  const leftBy = perDay.map((_, i) => ready - perDay.slice(0, i + 1).reduce((n, rs) => n + rs.length, 0));
  const shortDays = plan.days.map((d) => (d === now ? "Today" : fmtWeekday(d)));
  const byRecipe = preps
    .map((p, i) => {
      const s = stock.filter((x) => x.batch.mealPrepId === p.id && x.left > 0);
      const fridge = s.reduce((n, x) => n + x.fridgeCount, 0);
      const freezer = s.reduce((n, x) => n + x.freezerCount, 0);
      const spare = plan.spare.filter((x) => s.some((y) => y.batch.id === x.batchId));
      return { p, i, fridge, freezer, until: spare.find((x) => !x.frozen)?.until ?? spare[0]?.until ?? null, first: s[0]?.batch.id ?? null };
    })
    .filter((r) => r.fridge + r.freezer > 0);
  const deskRows = (
    <div className="v-desk" style={{ marginTop: 8 }}>
      <div className="v-desk-row3">
        <DeskCard title="Stock" note={`${ready} ${ready === 1 ? "portion" : "portions"}`}>
          {byRecipe.map((r) => (
            <button
              key={r.p.id}
              type="button"
              className="v-desk-stock"
              disabled={!r.first}
              onClick={() => r.first && setOpen({ batchId: r.first, frozen: r.fridge === 0, cell: null })}
            >
              <span>
                <b>{r.p.name}</b>
                <span className="v-muted v-small">
                  {[r.fridge && `${r.fridge} in the fridge`, r.freezer && `${r.freezer} frozen`].filter(Boolean).join(", ")}
                  {r.until ? ` · by ${fmtDM(r.until)}` : ""}
                </span>
              </span>
              <span className="v-desk-blocks" aria-hidden>
                {Array.from({ length: Math.min(12, r.fridge + r.freezer) }, (_, k) => (
                  <i key={k} style={{ background: k < r.fridge ? recipeColor(r.i).bg : "var(--v-blue-soft)" }} />
                ))}
              </span>
            </button>
          ))}
        </DeskCard>
        <DeskCard title="Cook next">
          {cookNext ? (
            <>
              <span className="v-desk-name">{cookNext.name}</span>
              <span className="v-muted v-small">
                {emptyFrom ? `The plan runs out ${runsOut(emptyFrom.day)} ${emptyFrom.meal}. ` : ""}
                {cookNext.portions} portions
              </span>
              <div className="v-btns">
                <button type="button" className="v-btn" onClick={() => addCookNext(cookNext)}>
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
        </DeskCard>
        <DeskCard title={shop?.name ?? "Shopping"} note={shop ? `${shop.items.filter((x) => !x.checked).length} to buy` : undefined}>
          {shop && shop.items.length > 0 ? (
            shop.items.slice(0, 6).map((it) => (
              <label key={it.id} className="v-desk-check">
                <input
                  type="checkbox"
                  checked={it.checked}
                  onChange={() =>
                    void act(it.checked ? "Back on the list" : "Bought", async () => {
                      await setShoppingChecked(db, it.id, !it.checked);
                      return () => setShoppingChecked(db, it.id, it.checked);
                    })
                  }
                />
                <span className={it.checked ? "v-strike" : undefined}>{it.name}</span>
                <span className="v-muted">{it.quantity === null ? "" : formatQuantity(it.quantity, it.unit)}</span>
              </label>
            ))
          ) : (
            <p className="v-muted v-small">Nothing to buy.</p>
          )}
          <button type="button" className="v-link" style={{ alignSelf: "start", marginTop: 6 }} onClick={onShopping}>
            Open Shopping
          </button>
        </DeskCard>
      </div>
      <div className="v-desk-row3">
        <DeskCard title="From meal prep" note="kcal a day, the next 5 days">
          <DeskBars values={sumOf("calories")} labels={shortDays} label="Calories from meal prep each day" color="var(--v-meal-prep)" height={90} />
        </DeskCard>
        <DeskCard title="Protein from meal prep" note="g a day">
          <DeskBars values={sumOf("proteinG")} labels={shortDays} label="Protein from meal prep each day" height={90} />
        </DeskCard>
        <DeskCard title="Portions left" note="fridge and freezer, by day">
          <DeskLine
            values={leftBy.map((n) => Math.max(0, n))}
            labels={shortDays}
            fmt={(v) => `${v} left`}
            label="Portions left after each day"
            fill
            height={90}
          />
        </DeskCard>
      </div>
    </div>
  );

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

      <div className="v-count">
        <span className="v-big">{ready === 0 ? 0 : planned}</span>
        <span>
          {ready === 0 ? "portions ready" : planned === 1 ? "meal planned" : "meals planned"}
          {desk && ready > 0 && (
            <span className="v-muted">
              {free ? ` · ${free} free` : ""}
              {emptyFrom ? ` · the plan runs out ${runsOut(emptyFrom.day)} ${emptyFrom.meal}` : ""}
            </span>
          )}
        </span>
      </div>

      {ready === 0 ? (
        <section aria-label="Cook next" className="v-section">
          <h2 className="v-h2">Cook next</h2>
          <ul className="v-list">
            {preps.map((r, i) => (
              <li key={r.id}>
                <button type="button" className="v-recipe-row" onClick={onRecipes}>
                  <i style={{ background: recipeColor(i).bg }} />
                  <span style={{ minWidth: 0 }}>
                    <span className="v-ellipsis">{r.name}</span>
                    <span className="v-muted" style={{ display: "block", fontSize: 12 }}>
                      {r.portions} portions{r.proteinG !== null ? `, ${int(r.proteinG)} g protein` : ""}
                    </span>
                  </span>
                  <b>{r.calories === null ? "–" : int(r.calories)}</b>
                </button>
              </li>
            ))}
          </ul>
          {preps.length === 0 && (
            <button type="button" className="v-btn-2 v-wide" onClick={onRecipes}>
              Add a recipe
            </button>
          )}
        </section>
      ) : (
        <>
          <section aria-label="The next five days" className="v-section v-plan" onPointerMove={move}>
            <div className="v-plan-day" aria-hidden>
              <span />
              <span className="v-muted v-small">Lunch</span>
              <span className="v-muted v-small">Dinner</span>
            </div>
            {plan.days.map((day) => (
              <div key={day} className="v-plan-day">
                <span>{dayLabel(day)}</span>
                {plan.cells
                  .filter((c) => c.day === day)
                  .map((c) => {
                    const passed = c.kind !== "planned" && day === now && c.meal === "lunch" && hour >= 15;
                    const col = c.kind === "planned" ? colorOf(c.batchId) : null;
                    const kcal = c.kind === "planned" ? kcalOf(c.batchId) : null;
                    return (
                      <button
                        key={key(c)}
                        type="button"
                        data-slot={key(c)}
                        className={`v-meal${c.kind === "planned" ? " v-filled" : ""}${c.kind === "free" || c.kind === "empty" ? " v-free" : ""}`}
                        style={{
                          opacity: dragging === key(c) ? 0.4 : 1,
                          touchAction: c.kind === "planned" ? "none" : undefined,
                          ...(col ? { background: col.bg, color: col.fg } : {}),
                        }}
                        aria-label={`${dayLabel(day)} ${c.meal}: ${cellText(c)}`}
                        onPointerDown={down(c)}
                        onPointerUp={up(c)}
                        // A click with no pointer behind it (a screen reader, a script) opens the meal too.
                        onClick={(e) => e.detail === 0 && tap(c)}
                        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), tap(c))}
                      >
                        {c.kind === "planned" ? (
                          <>
                            <span className="v-meal-name">{c.name}</span>
                            {c.frozen && <span className="v-snow-badge">{Svg.snow}</span>}
                            <span className="v-meal-sub">
                              {c.frozen ? (c.late ? "Thaw now" : `Thaw ${dayLabel(c.thawDay!)}`) : kcal !== null ? `${int(kcal)} kcal` : ""}
                            </span>
                          </>
                        ) : (
                          <span className="v-muted">{passed ? "Passed" : c.kind === "eaten" ? "Eaten" : "Free"}</span>
                        )}
                      </button>
                    );
                  })}
              </div>
            ))}
            <p className="v-muted v-small" style={{ margin: "4px 0 0" }}>
              Hold and drag a meal to move it.
            </p>
          </section>

          {desk ? (
            deskRows
          ) : (
            <div className="v-cols">
              {plan.spare.length > 0 && (
                <section aria-label="Spare" className="v-section v-col">
                  <h2 className="v-h2">Spare</h2>
                  <ul className="v-list">
                    {plan.spare.map((sp) => (
                      <li key={`${sp.batchId}:${sp.frozen}`}>
                        <button type="button" className="v-spare-row" onClick={() => setOpen({ batchId: sp.batchId, frozen: sp.frozen, cell: null })}>
                          <i style={{ background: colorOf(sp.batchId).bg }} />
                          <span className="v-ellipsis">
                            <b>{sp.portions}</b> {sp.name}
                          </span>
                          <span className="v-muted v-small">
                            {sp.frozen ? (
                              <>
                                <span className="v-snow">{Svg.snow}</span> Freezer, by {fmtDM(sp.until)}
                              </>
                            ) : (
                              `Fridge, by ${fmtDM(sp.until)}`
                            )}
                          </span>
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
          )}
        </>
      )}

      {open && (
        <PortionSheet
          db={db}
          open={open}
          recipe={recipeOf(open.batchId)}
          batch={stock.find((x) => x.batch.id === open.batchId)?.batch ?? null}
          until={open.cell?.eatBy ?? plan.spare.find((x) => x.batchId === open.batchId && x.frozen === open.frozen)?.until ?? null}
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

/** The canvas's recipe colours, one per recipe in order: light ones carry ink, dark ones white. */
const RECIPE_COLORS = [
  { bg: "var(--v-food-soft)", fg: "var(--v-ink)" },
  { bg: "var(--v-recipe-dark)", fg: "var(--v-on-color)" },
  { bg: "var(--v-meal-dinner)", fg: "var(--v-ink)" },
  { bg: "var(--v-meal-prep)", fg: "var(--v-on-color)" },
  { bg: "var(--v-drink)", fg: "var(--v-on-color)" },
  { bg: "var(--v-meal-breakfast)", fg: "var(--v-ink)" },
];
export const recipeColor = (i: number) => RECIPE_COLORS[(i < 0 ? 0 : i) % RECIPE_COLORS.length];

/**
 * A portion (canvas, board PrepOpen): its name; where it is and since when; its four figures; the
 * meal it is planned for with Skip meal; what today would come to with it; I ate it; Freeze (or
 * Thaw in fridge) and Throw away. Each with Undo.
 */
function PortionSheet({
  db,
  open,
  recipe,
  batch,
  until,
  onClose,
  act,
}: {
  db: SqlDriver;
  open: Open;
  recipe: MealPrep | null;
  batch: { localDay: string } | null;
  until: string | null;
  onClose: () => void;
  act: (text: string, fn: () => Promise<(() => Promise<unknown>) | null>) => void;
}) {
  const [day, setDay] = useState<{ eaten: number; target: number } | null>(null);
  useEffect(() => {
    const d = today();
    void Promise.all([nutritionRange(db, d, d), listDrinks(db, d, d), getNutritionTargets(db)]).then(([n, drinks, t]) => {
      if (t.calories === null) return;
      setDay({ eaten: (n[0]?.calories ?? 0) + drinks.reduce((s, x) => s + x.kcal, 0), target: t.calories });
    });
  }, [db]);
  const [thawedDays, setThawed] = useState<number | null>(null);
  useEffect(() => {
    if (open.frozen) void getThawedDays(db).then(setThawed);
  }, [db, open.frozen]);
  const keeps = thawedDays ?? recipe?.fridgeDays ?? 1;
  const tz = timeZone();
  const moveAndUndo = (kind: "freeze" | "thaw" | "discard") => async () => {
    const id = await addMove(db, { batchId: open.batchId, kind, fromLoc: open.frozen ? "freezer" : "fridge", portions: 1, timeZone: tz });
    return () => undoMove(db, id);
  };
  // Thawed portions keep the days set below (the recipe's fridge days until the owner sets them), counted from the day they are ready (domain/mealprep/stock.ts), so say until when (stories M14, M16).
  const thawText = () => {
    if (!recipe) return "Thawing in the fridge";
    const eatBy = addDays(today(), Math.ceil(recipe.thawHours / 24) + keeps);
    return `Thawing in the fridge, good until ${fmtWeekday(eatBy)} ${fmtDM(eatBy)}`;
  };
  const c = open.cell;
  const kcal = recipe?.calories ?? null;
  const leaves = day && kcal !== null ? day.target - day.eaten - kcal : null;
  const scale = day ? Math.max(day.target, day.eaten + (kcal ?? 0)) : 1;
  const fig = (label: string, v: number | null, unit = "") => (
    <div>
      <div className="v-muted" style={{ fontSize: 12 }}>
        {label}
      </div>
      <b style={{ fontSize: 16 }}>{v === null ? "–" : `${int(v)}${unit}`}</b>
    </div>
  );
  return (
    <Sheet title={recipe?.name ?? "Portion"} onClose={onClose}>
      <div className="v-portion-where">
        <span className="v-chip">{open.frozen ? "In the freezer" : "In the fridge"}</span>
        {batch && (
          <span className="v-muted v-small">
            Cooked {fmtWeekday(batch.localDay)} {Number(batch.localDay.slice(8))}
            {until ? `, ${open.frozen ? "good until" : "eat by"} ${fmtWeekday(until)} ${Number(until.slice(8))}` : ""}
          </span>
        )}
      </div>
      {recipe && (
        <div className="v-portion-figs">
          {fig("Calories", recipe.calories)}
          {fig("Protein", recipe.proteinG, " g")}
          {fig("Carbs", recipe.carbsG, " g")}
          {fig("Fat", recipe.fatG, " g")}
        </div>
      )}
      {c && (
        <div className="v-portion-plan">
          <span>
            Planned for {c.day === today() ? "today" : `${fmtWeekday(c.day)} ${Number(c.day.slice(8))}`} {c.meal}
          </span>
          <button
            type="button"
            className="v-link"
            style={{ fontWeight: 600 }}
            onClick={() =>
              act("Meal skipped, the portion is in Spare", async () => {
                const prev = await setSlot(db, c.day, c.meal, { state: "free", batchId: null });
                return () => setSlot(db, c.day, c.meal, prev);
              })
            }
          >
            Skip meal
          </button>
        </div>
      )}
      {day && kcal !== null && (
        <>
          <div className="v-portion-bar" aria-hidden>
            <span style={{ width: `${(day.eaten / scale) * 100}%`, background: "var(--v-ink)" }} />
            <span style={{ width: `${(kcal / scale) * 100}%`, background: "var(--v-food)" }} />
          </div>
          <p className="v-muted v-small" style={{ margin: "6px 0 0" }}>
            {leaves !== null && leaves >= 0 ? `Leaves ${int(leaves)} kcal today` : `${int(-(leaves ?? 0))} kcal over today`}
          </p>
        </>
      )}
      {!open.frozen && (
        <button
          type="button"
          className="v-btn v-wide"
          style={{ marginTop: 14 }}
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
      <div className="v-btns" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="v-btn-2"
          onClick={() => act(open.frozen ? thawText() : "Moved to the freezer", moveAndUndo(open.frozen ? "thaw" : "freeze"))}
        >
          {open.frozen ? "Thaw in fridge" : "Freeze"}
        </button>
        <button type="button" className="v-btn-2" onClick={() => act("Thrown away", moveAndUndo("discard"))}>
          Throw away
        </button>
      </div>
      {open.frozen && (
        <div className="v-thawed-days">
          <div>
            <div>Once thawed, keeps</div>
            <div className="v-muted v-small">For every recipe</div>
          </div>
          <Stepper
            label="Days a thawed portion keeps"
            value={keeps}
            min={1}
            max={7}
            format={(n) => `${n} ${n === 1 ? "day" : "days"}`}
            onChange={(n) => {
              setThawed(n);
              void setThawedDays(db, n);
            }}
          />
        </div>
      )}
    </Sheet>
  );
}
