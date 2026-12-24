import type { Workout } from "../../domain/me/workouts";
import { fmtDM, fmtTime, fmtWeekday, int, Svg } from "../../ui/kit";

/** Minutes a km, from the moving time when the watch has it; none for a walk round the block. */
export const pace = (w: Workout) => (w.distanceM && w.durationS && w.distanceM > 200 ? (w.movingS ?? w.durationS) / 60 / (w.distanceM / 1000) : null);
export const fmtPace = (minPerKm: number) => `${Math.floor(minPerKm)}:${String(Math.round((minPerKm % 1) * 60) % 60).padStart(2, "0")} /km`;
export const fmtDur = (s: number) =>
  s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")}` : `${Math.round(s / 60)} min`;

/** A run tapped on the chart: everything about it, under the chart (canvas O07). */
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
