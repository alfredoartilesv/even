import { addDays } from "../../core/tz";
import type { Workout } from "../../domain/me/workouts";
import { fmtDM, fmtTime, fmtWeekday, int, Seg, Svg } from "../../ui/kit";

/** The chart: 7 days this month against the month before and older (the owner, 23 Dec 2026). */
export const TONE = ["var(--v-blue)", "var(--v-blue-soft)", "var(--v-track-strong)"];
/** The four weeks of 4 weeks, oldest to latest, light to dark. */
export const WEEK_TONE = ["var(--v-feel-2)", "var(--v-feel-3)", "var(--v-feel-4)", "var(--v-feel-5)"];
/**
 * Year in the chart: one shade a month, from amber for the oldest month shown through green to
 * the app's blue for the latest (the owner, 26 Dec 2026).
 */
const MONTH_STOPS = ["var(--v-meal-prep)", "var(--v-good)", "var(--v-blue)"];
export function monthShade(i: number, n: number): string {
  const t = n <= 1 ? 1 : i / (n - 1);
  const at = t * (MONTH_STOPS.length - 1);
  const k = Math.min(MONTH_STOPS.length - 2, Math.floor(at));
  const p = Math.round((at - k) * 100);
  return `color-mix(in oklab, ${MONTH_STOPS[k + 1]} ${p}%, ${MONTH_STOPS[k]})`;
}
// The month list under the chart: contrasting hues, one per calendar month, so where one month
// ends and the next starts shows at a glance (the owner, 30 Dec 2026). The chart keeps its shades.
const MONTH_TONE = [
  "var(--series-2)",
  "var(--series-7)",
  "var(--series-3)",
  "var(--series-5)",
  "var(--series-4)",
  "var(--series-9)",
  "var(--series-8)",
  "var(--series-10)",
  "var(--series-11)",
  "var(--series-6)",
  "var(--series-12)",
  "var(--series-1)",
];
/** The same January every year; neighbours never alike. */
export const monthTone = (m: string) => MONTH_TONE[Number(m.slice(5, 7)) - 1] ?? MONTH_TONE[0];

/** Minutes a km, from the moving time when the watch has it; none for a walk round the block. */
export const pace = (w: Workout) => (w.distanceM && w.durationS && w.distanceM > 200 ? (w.movingS ?? w.durationS) / 60 / (w.distanceM / 1000) : null);
export const fmtPace = (minPerKm: number) => `${Math.floor(minPerKm)}:${String(Math.round((minPerKm % 1) * 60) % 60).padStart(2, "0")} /km`;
export const fmtDur = (s: number) =>
  s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")}` : `${Math.round(s / 60)} min`;

/** A run tapped on the chart: everything about it, under the chart (canvas O07). */
/**
 * The pace axis zoomed to most runs (the 5th to 95th percentile, with a little room), so one walk-paced
 * or sprint run does not squash the rest into a thin band (the owner, 27 Dec). A run past either edge
 * sits on the edge, drawn hollow; `out` says which runs those are.
 */
export function paceAxis(paces: number[]): { lo: number; hi: number; at: (p: number) => number; out: (p: number) => boolean } {
  const sorted = [...paces].sort((a, b) => a - b);
  const q = (f: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))] ?? 0;
  const many = sorted.length >= 10;
  const a = many ? q(0.05) : (sorted[0] ?? 0);
  const b = many ? q(0.95) : (sorted[sorted.length - 1] ?? 0);
  const pad = Math.max(0.05, (b - a) * 0.1);
  const lo = a - pad;
  const hi = b + pad;
  return { lo, hi, at: (p) => Math.min(hi, Math.max(lo, p)), out: (p) => p < lo || p > hi };
}

/** One run in Activities' list; picking it opens its card under the chart, alone (the owner's ask, 29 Dec 2026). */
export function RunRow({ w, onPick }: { w: Workout; onPick: (w: Workout) => void }) {
  return (
    <button type="button" className="v-run-row" onClick={() => onPick(w)}>
      <span>
        {fmtWeekday(w.day)} {fmtDM(w.day)}
        <span className="v-muted" style={{ display: "block", fontSize: 12 }}>
          Run, {w.durationS ? fmtDur(w.durationS) : ""} at {fmtPace(pace(w)!)}
        </span>
      </span>
      <b>{(w.distanceM! / 1000).toFixed(1)} km</b>
      <span className="v-chev">{Svg.chev}</span>
    </button>
  );
}

export function RunCard({ w, onClose }: { w: Workout; onClose: () => void }) {
  const p = pace(w);
  return (
    <section className="v-run-card" aria-label="The run">
      <div style={{ display: "flex", alignItems: "center" }}>
        <b style={{ flex: 1, fontSize: 16 }}>
          {fmtWeekday(w.day)} {fmtDM(w.day)}
          {w.startMs ? `, ${fmtTime(w.startMs)}` : ""}
        </b>
        <button type="button" className="v-icon-btn" aria-label="Hide the run" onClick={onClose} style={{ marginRight: -10 }}>
          {Svg.down}
        </button>
      </div>
      <div className="v-run-figs">
        <Tile label="Distance" v={w.distanceM !== null ? `${(w.distanceM / 1000).toFixed(2)} km` : "–"} />
        <Tile label="Time" v={w.durationS !== null ? fmtDur(w.durationS) : "–"} />
        <Tile label="Pace" v={p !== null ? fmtPace(p) : "–"} />
        <Tile label="Calories" v={w.kcal !== null ? int(w.kcal) : "–"} />
        <Tile label="Heart, avg, max" v={w.avgHr !== null ? `${int(w.avgHr)}${w.maxHr !== null ? `, ${int(w.maxHr)}` : ""}` : "–"} />
        <Tile label="Climb" v={w.elevationM !== null ? `${int(w.elevationM)} m` : "–"} />
      </div>
      {(w.aerobicTe !== null || w.anaerobicTe !== null) && (
        <p style={{ margin: "12px 0 0", paddingTop: 10, borderTop: "1px solid var(--v-track)", fontSize: 14 }}>
          Aerobic {(w.aerobicTe ?? 0).toFixed(1)} and anaerobic {(w.anaerobicTe ?? 0).toFixed(1)} of 5
        </p>
      )}
    </section>
  );
}

const Tile = ({ label, v }: { label: string; v: string }) => (
  <div className="v-tile">
    <span>{label}</span>
    <b>{v}</b>
  </div>
);

export type APeriod = "7" | "28" | "year";

/** The span a period covers, `back` steps before the latest (7 and 28 days end today, Year is the calendar year). */
export function aSpan(period: APeriod, back: number, now: string): { from: string; to: string } {
  if (period === "year") {
    const y = Number(now.slice(0, 4)) - back;
    return { from: `${y}-01-01`, to: y === Number(now.slice(0, 4)) ? now : `${y}-12-31` };
  }
  const n = period === "7" ? 7 : 28;
  const to = addDays(now, -n * back);
  return { from: addDays(to, -(n - 1)), to };
}

/** 7 days, 4 weeks or Year, and the arrows to step back through them. */
export function PeriodBar({
  period,
  label,
  back,
  onPeriod,
  onBack,
}: {
  period: APeriod;
  label: string;
  back: number;
  onPeriod: (p: APeriod) => void;
  onBack: (back: number) => void;
}) {
  return (
    <>
      <Seg
        label="Period"
        items={[
          { id: "7", label: "7 days" },
          { id: "28", label: "4 weeks" },
          { id: "year", label: "Year" },
        ]}
        value={period}
        onChange={onPeriod}
      />
      <div className="v-datebar">
        <button type="button" className="v-icon-btn" aria-label="Back" onClick={() => onBack(back + 1)}>
          {Svg.back}
        </button>
        <span className="v-date">{label}</span>
        <button type="button" className="v-icon-btn" aria-label="Next" disabled={back === 0} onClick={() => onBack(back - 1)}>
          {Svg.next}
        </button>
      </div>
    </>
  );
}
