import { useRef, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import type { Choice } from "../../ui/layout";
import { RecipesView } from "./RecipesView";
import { ShoppingLists } from "./ShoppingLists";
import { Seg, Title } from "../../ui/kit";
import { ReadyView } from "./ReadyView";
import { useDesk } from "../../ui/wide";

export type MealPrepView = "plan" | "recipes" | "shopping";

/** 2.0: three sections. Ready is the five-day plan with what is in the fridge and freezer (it took over Stock). */
export const MEAL_PREP_VIEWS: Choice<MealPrepView>[] = [
  { id: "plan", label: "Ready" },
  { id: "recipes", label: "Recipes" },
  { id: "shopping", label: "Shopping" },
];

interface Props {
  db: SqlDriver;
  /** Owned by the app shell, so Today and Food open the stock. */
  view: MealPrepView;
  onView: (view: MealPrepView) => void;
  /** Bumped after changes elsewhere (sync, chat). */
  version: number;
  /** After any write here, so the Dashboard reloads. */
  onChanged: () => void;
}

/**
 * Meal prep (2.0): Ready (lunch and dinner for five days, spare portions, what to cook next),
 * Recipes (cook, or put on a shopping list) and Shopping (named lists, checkout, history).
 */
export function MealPrepScreen({ db, view, onView, version, onChanged }: Props) {
  // Bumped after any write so the other views reload when opened.
  const [local, setLocal] = useState(0);
  const changed = () => {
    setLocal((v) => v + 1);
    onChanged();
  };
  const v = version + local;
  const page = useRef<HTMLElement>(null);
  const desk = useDesk(page);

  return (
    <section className="v-page v-wide" ref={page}>
      <header className="v-pagebar">
        <div className="v-head">
          <Title>Meal prep</Title>
        </div>
        <Seg items={MEAL_PREP_VIEWS} value={view} onChange={onView} label="Meal prep views" />
      </header>
      {view === "plan" && (
        <ReadyView db={db} version={v} onChanged={changed} onRecipes={() => onView("recipes")} onShopping={() => onView("shopping")} desk={desk} />
      )}
      {view === "recipes" && (
        <RecipesView db={db} version={v} onChanged={changed} onShopping={() => onView("shopping")} onStock={() => onView("plan")} desk={desk} />
      )}
      {view === "shopping" && <ShoppingLists db={db} version={v} onChanged={changed} desk={desk} />}
    </section>
  );
}
