import { fmtWeight, type WeightUnit } from "../../core/units";
import type { Estimates as Figures } from "../../domain/settings/profile";

const BMI_WORD = { underweight: "underweight", healthy: "healthy range", overweight: "overweight", obese: "obese" } as const;
const kcal = (n: number) => `${Math.round(n).toLocaleString()} kcal`;

/**
 * Profile's estimates (audited 29 Dec 2026, the owner's ask): what the energy formula suggests, named
 * as suggestions so they are not mistaken for the targets set in Settings > Targets, each with what it
 * rests on, and what is missing when a figure cannot be made. No age row: the birth date is above.
 */
export function Estimates({ live, weightKg, unit, goal }: { live: Figures; weightKg: number | null; unit: WeightUnit; goal: string }) {
  const rows: [string, string | null, string?][] = [
    ["BMI", live.bmi ? live.bmi.value.toFixed(1) : null, live.bmi ? `${BMI_WORD[live.bmi.class]}, at ${fmtWeight(weightKg ?? 0, unit)}` : undefined],
    ["Basal (BMR)", live.bmrKcal === null ? null : kcal(live.bmrKcal), "what your body burns at rest"],
    ["Daily energy", live.tdeeKcal === null ? null : kcal(live.tdeeKcal), "with your activity level"],
    [
      "Suggested calories",
      live.target ? kcal(live.target.kcal) : null,
      live.target?.floored ? "held at your BMR: the goal would need less" : goal.toLowerCase(),
    ],
    ["Suggested protein", live.proteinG === null ? null : `${live.proteinG} g a day`],
  ];
  return (
    <>
      <div className="v-targets-head">
        <span className="v-muted">Your estimates</span>
      </div>
      <ul className="v-list">
        {rows.map(([label, value, note]) => (
          <li key={label} className="v-target-row">
            <span>
              {label}
              {note && <span className="v-muted v-row-sub">{note}</span>}
            </span>
            <b>{value ?? "–"}</b>
          </li>
        ))}
      </ul>
      {live.missing.length > 0 && <p className="v-muted v-small">Add your {live.missing.join(", ")} to see every estimate.</p>}
    </>
  );
}
