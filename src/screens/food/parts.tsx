import { useState } from "react";
import { MEAL_NAME, type MealKind, type RangeSummary } from "../../domain/food/rangeSummary";
import { fmtDM, fmtTime, fmtWeekday, int } from "../../ui/kit";

/** Pieces Food shows on the phone and on a computer alike. */

// Meal colours by kind, for the range views.
export const KIND_COLOR: Record<MealKind, string> = {
  breakfast: "var(--v-meal-breakfast)",
  prep: "var(--v-meal-prep)",
  lunch: "var(--v-food)",
  snack: "var(--v-meal-snack)",
  dinner: "var(--v-meal-dinner)",
  other: "var(--v-band)",
  drink: "var(--v-drink)",
};

/**
 * The day's total over the target, a bar that turns orange past it, and four figures under it. An
 * average also says how much of it was drinks; food is what is left of the rounded total, so the two always add up.
 */
export function FoodHead({
  total,
  drinks = 0,
  target,
  macros,
}: {
  total: number;
  drinks?: number;
  target: number | null;
  macros: { name: string; v: number | null; goal: number | null; unit?: string }[];
}) {
  const max = Math.max(target ?? 0, total, 1);
  return (
    <>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <span className="v-food-big">{int(total)}</span>
        {target !== null && (
          <span className="v-muted" style={{ fontSize: 20, fontWeight: 500 }}>
            / {int(target)}
          </span>
        )}
      </div>
      {drinks > 0 && (
        <div className="v-muted" style={{ marginTop: 6, fontSize: 14 }}>
          Food {int(Math.round(total) - Math.round(drinks))}, drinks {int(drinks)}
        </div>
      )}
      <div className="v-food-bar" aria-hidden>
        <span style={{ width: `${(Math.min(total, target ?? total) / max) * 100}%`, background: "var(--v-ink)" }} />
        {target !== null && total > target && <span style={{ width: `${((total - target) / max) * 100}%`, marginLeft: 2, background: "var(--v-food)" }} />}
      </div>
      <div className="v-food-macros">
        {macros.map((m) => (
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
    </>
  );
}

/** What added the most in a range: a tap opens every time it was had, and a time opens that day. */
export function TopFoods({ top, onEntry }: { top: RangeSummary["top"]; onEntry: (day: string, id: string) => void }) {
  const [openTop, setOpenTop] = useState<string | null>(null);
  const [many, setMany] = useState(false);
  const shown = top.slice(0, many ? 15 : 5);
  return (
    <section aria-label="What added the most" className="v-section">
      <h2 className="v-h2" style={{ margin: "0 0 4px" }}>
        What added the most
      </h2>
      {shown.map((t) => (
        <div key={t.key}>
          <button type="button" className="v-top-btn" aria-expanded={openTop === t.key} onClick={() => setOpenTop(openTop === t.key ? null : t.key)}>
            <span className="v-top-grid">
              <span className="v-top-name">{t.name}</span>
              <b>{int(t.kcal)}</b>
              <span className="v-muted v-top-sub">
                {t.times > 1 ? `${t.times} times, ${int(t.kcal / t.times)} each` : "Once"}
                {t.drink ? (t.spent ? `, €${t.spent.toFixed(2)}` : "") : t.proteinEach !== null ? `, ${int(t.proteinEach)} g protein` : ""}
                {t.times > 1 ? ", last " : ", "}
                {fmtDM(t.last)}
              </span>
              <span className="v-muted" style={{ fontSize: 13, textAlign: "right" }}>
                {Math.round(t.share * 100)}%
              </span>
            </span>
            <span className="v-top-bar">
              <span style={{ width: `${(t.kcal / Math.max(1, top[0].kcal)) * 100}%`, background: t.drink ? "var(--v-drink)" : "var(--v-food)" }} />
            </span>
          </button>
          {openTop === t.key && (
            <div style={{ paddingBottom: 10 }}>
              {t.each.map((e) => (
                <button key={e.id} type="button" className="v-top-each" onClick={() => onEntry(e.day, e.id)}>
                  <span>
                    {fmtWeekday(e.day)} {fmtDM(e.day)}, {fmtTime(e.atMs)}
                  </span>
                  <span className="v-muted" style={{ fontSize: 13 }}>
                    {MEAL_NAME[e.kind].replace("Drinks", "Drink").replace("Snacks", "Snack")}
                  </span>
                  <span>{int(e.kcal)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      {top.length > 5 && (
        <button type="button" className="v-link" style={{ minHeight: 44, textDecoration: "underline" }} onClick={() => setMany(!many)}>
          {many ? "Show 5" : `Show ${Math.min(15, top.length)}`}
        </button>
      )}
    </section>
  );
}
