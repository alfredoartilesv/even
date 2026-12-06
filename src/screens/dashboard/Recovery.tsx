import type { Dashboard } from "../../domain/dashboard/dashboard";
import { restingHrVsAverage } from "../../domain/metrics/usual";
import { StatTile } from "../../ui/charts";

const int = (n: number) => Math.round(n).toLocaleString();
/** Hours and minutes, "7 h 05", for sleep. */
export const hm = (seconds: number) => {
  // Rounded to the minute first, so 7 h 59 min 40 s reads 8 h 00, not 7 h 60.
  const min = Math.round(seconds / 60);
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
};

const HR_WORDS = { below: "below your 7-day average", within: "about your 7-day average", above: "above your 7-day average" } as const;

/**
 * Sleep, Body Battery and resting heart rate from the watch. As the morning's lead card it gets a
 * title and one sentence that puts the three together; later in the day it is the row of tiles.
 */
export function Recovery({ d, weekRestingHr, lead }: { d: Dashboard; weekRestingHr: number | null; lead: boolean }) {
  const sleep = d.body.sleep.total;
  const score = d.body.sleepScore.total;
  const high = d.body.bodyBatteryHigh.total;
  const rhr = d.body.restingHr.total;
  const hr = restingHrVsAverage(rhr, weekRestingHr);
  const tiles = (
    <>
      <StatTile label="Sleep" value={sleep !== null ? hm(sleep) : null} note={score !== null ? `score ${int(score)}` : undefined} />
      <StatTile
        label="Body Battery"
        value={high !== null ? int(high) : null}
        note={d.body.bodyBatteryLow.total !== null ? `low ${int(d.body.bodyBatteryLow.total)}` : undefined}
      />
      <StatTile
        label="Resting HR"
        value={rhr !== null ? int(rhr) : null}
        unit="bpm"
        note={weekRestingHr !== null ? `7-day avg ${int(weekRestingHr)}` : undefined}
      />
    </>
  );
  if (!lead) {
    return (
      <section className="card today-tiles recovery" aria-label="Recovery">
        {tiles}
      </section>
    );
  }
  const line = [
    sleep !== null ? `${hm(sleep)} of sleep${score !== null ? `, score ${int(score)}` : ""}.` : null,
    high !== null ? `Body Battery charged to ${int(high)}.` : null,
    rhr !== null ? `Resting heart rate ${int(rhr)}${hr ? `, ${HR_WORDS[hr]}` : ""}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section className="card recovery-lead" aria-labelledby="last-night">
      <h2 id="last-night">Last night</h2>
      <p className="recovery-line">{line || "Nothing from the watch for last night yet. It comes in with the next sync."}</p>
      <div className="today-tiles recovery">{tiles}</div>
    </section>
  );
}
