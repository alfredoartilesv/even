import type { Estimates as Figures } from "../../domain/settings/profile";

const kcal = (n: number) => `${Math.round(n).toLocaleString()} kcal`;

/**
 * Profile's estimates: what the energy formula suggests, named as suggestions so they are not taken
 * for the targets in Settings > Targets. Figures only, with no notes (the owner's ask, 29 Dec 2026).
 */
export function Estimates({ live }: { live: Figures }) {
  const rows: [string, string | null][] = [
    ["BMI", live.bmi ? live.bmi.value.toFixed(1) : null],
    ["Basal (BMR)", live.bmrKcal === null ? null : kcal(live.bmrKcal)],
    ["Daily energy", live.tdeeKcal === null ? null : kcal(live.tdeeKcal)],
    ["Suggested calories", live.target ? kcal(live.target.kcal) : null],
    ["Suggested protein", live.proteinG === null ? null : `${live.proteinG} g a day`],
  ];
  return (
    <>
      <div className="v-targets-head">
        <span className="v-muted">Your estimates</span>
      </div>
      <ul className="v-list">
        {rows.map(([label, value]) => (
          <li key={label} className="v-target-row">
            <span>{label}</span>
            <b>{value ?? "–"}</b>
          </li>
        ))}
      </ul>
    </>
  );
}
