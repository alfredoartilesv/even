import { useEffect, useState } from "react";
import { createLogger } from "../../core/log";
import { addDays } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import { BarChart, StackedBar } from "../../ui/charts";
import { fmtDay } from "../../ui/common";
import { ChipGroup } from "../../ui/controls";
import { Icon } from "../../ui/icons";
import type { MetricCategory } from "../../domain/metrics/catalog";
import { CATEGORY_LABEL, CATEGORY_ORDER, displayCategory, metricLabel, metricValue } from "../../domain/metrics/display";
import { metricDays, type DayValue } from "../../domain/metrics/queries";
import { usualRange, usualSentence } from "../../domain/metrics/usual";
import { fmtDuration } from "../../domain/me/workouts";

/** The category last looked at, kept while the app runs so moving between days keeps it. */
let lastCategory: MetricCategory | null = null;

/** Sleep stages as Garmin's sync and its export name them, in the order they are drawn. Fixed color slots. */
const STAGES: { label: string; match: RegExp; slot: number }[] = [
  { label: "Deep", match: /^sleep_deep/, slot: 7 },
  { label: "Light", match: /^sleep_light/, slot: 1 },
  { label: "REM", match: /^sleep_rem/, slot: 5 },
  { label: "Awake", match: /^sleep_awake/, slot: 4 },
];

/** The headline number of each kind leads its group: total sleep and its score, steps, calories, resting heart rate... */
const LEAD = [
  "sleep_durationInSeconds",
  "sleep_overallSleepScore",
  "daily_steps",
  "daily_totalKilocalories",
  "daily_activeKilocalories",
  "daily_distanceInMeters",
  "daily_restingHeartRateInBeatsPerMinute",
  "hrv_lastNightAvg",
  "dailyBodyBattery_highestValue",
  "daily_averageStressLevel",
  "body_weightInGrams",
];
const lead = (metric: string) => {
  const i = LEAD.indexOf(metric);
  return i < 0 ? LEAD.length : i;
};

const log = createLogger("activity");

/** How many days a number's page shows, the day itself included; the days before it make the usual range. */
const DETAIL_DAYS = 30;

const nameOf = (v: DayValue) => (v.label === v.metric ? metricLabel(v.metric) : v.label);

/**
 * A watch number's page, under the grid: its last 30 days as bars, the day picked, and one sentence
 * on where the day sits against the owner's usual range (the UX audit, 6 Dec 2026: a bare "54" says
 * nothing). Everything is read and worked out on this device.
 */
export function MetricDetailPanel({ row, day, values, onClose }: { row: DayValue; day: string; values: Map<string, number>; onClose: () => void }) {
  const from = addDays(day, 1 - DETAIL_DAYS);
  const x = Array.from({ length: DETAIL_DAYS }, (_, i) => addDays(from, i));
  const format = (v: number) => metricValue(row.metric, v, row.unit);
  const usual = usualRange(x.filter((d) => d < day && values.has(d)).map((d) => values.get(d)!));
  const label = nameOf(row);
  return (
    <div className="metric-detail" id={`detail-${row.metric}`}>
      <div className="metric-detail-head">
        <p className="grow">{usualSentence(label, row.value, usual, { partial: row.partial, format })}</p>
        <button type="button" className="icon-button" aria-label={`Close ${label}`} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <BarChart
        title={`${label}, last ${DETAIL_DAYS} days`}
        x={x}
        values={x.map((d) => values.get(d) ?? null)}
        formatX={(d) => String(Number(d.slice(8)))}
        formatXLong={fmtDay}
        formatValue={format}
        selected={day}
        height={140}
      />
    </div>
  );
}

/** Reads the open number's 30 days, then draws its page. */
function MetricDetail({ db, row, day, onClose }: { db: SqlDriver; row: DayValue; day: string; onClose: () => void }) {
  const [values, setValues] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    let live = true;
    setValues(null);
    void metricDays(db, row.metric, addDays(day, 1 - DETAIL_DAYS), day).then(
      (r) => live && setValues(r.values),
      (err) => log.warn("metric days not read", { metric: row.metric, err }),
    );
    return () => void (live = false);
  }, [db, row.metric, day]);
  return values && <MetricDetailPanel row={row} day={day} values={values} onClose={onClose} />;
}

/**
 * Every number the watch sent for the day, one kind at a time: chips for activity, heart, sleep...
 * (with how many each has), then the numbers as a two-column grid with plain names and units. Sleep
 * adds its stages as one bar. The device is named once; per number only when several sent it. A
 * tap on a number opens its page under the grid.
 */
export function SyncedNumbers({ db, day, metrics }: { db: SqlDriver; day: string; metrics: DayValue[] }) {
  const devices = [...new Set(metrics.map((v) => v.device).filter(Boolean))];
  const perMetric = new Map<string, number>();
  for (const v of metrics) perMetric.set(v.metric, (perMetric.get(v.metric) ?? 0) + 1);
  const groups = CATEGORY_ORDER.map((c) => ({
    category: c,
    rows: metrics.filter((v) => displayCategory(v.metric, v.category) === c).sort((a, b) => lead(a.metric) - lead(b.metric)),
  })).filter((g) => g.rows.length);
  const [picked, setPicked] = useState<MetricCategory | null>(lastCategory);
  const [detail, setDetail] = useState<string | null>(null);
  const open = groups.find((g) => g.category === picked) ?? groups[0];
  if (!open) return null;
  const key = (v: DayValue) => `${v.metric}|${v.device}`;
  const shown = open.rows.find((v) => key(v) === detail);

  const stages = open.category === "sleep" ? STAGES.map((s) => ({ ...s, row: open.rows.find((r) => s.match.test(r.metric)) })).filter((s) => s.row) : [];

  return (
    // One block with its own tight spacing: the title with its count, the kinds, the numbers.
    <section className="synced-block" aria-labelledby="synced-title">
      <div className="section-head">
        <h2 id="synced-title">From your watch</h2>
        <span className="muted small">
          {metrics.length} numbers{devices.length === 1 ? ` from ${devices[0]}` : devices.length > 1 ? ` from ${devices.length} devices` : ""}
        </span>
      </div>
      <ChipGroup
        label="Kind of number"
        options={groups.map((g) => ({ id: g.category, label: `${CATEGORY_LABEL[g.category]} ${g.rows.length}` }))}
        value={open.category}
        onChange={(c) => {
          setPicked((lastCategory = c));
          setDetail(null);
        }}
      />
      <div className="card synced">
        {stages.length >= 2 && (
          <StackedBar parts={stages.map((s) => ({ label: s.label, value: s.row!.value, slot: s.slot }))} format={fmtDuration} label="Sleep stages" />
        )}
        <ul className="synced-grid">
          {open.rows.map((v) => (
            <li key={key(v)}>
              <button
                type="button"
                className={detail === key(v) ? "synced-cell open" : "synced-cell"}
                aria-expanded={detail === key(v)}
                aria-controls={detail === key(v) ? `detail-${v.metric}` : undefined}
                onClick={() => setDetail(detail === key(v) ? null : key(v))}
              >
                <span className="grow">
                  <span className="muted small block">{nameOf(v)}</span>
                  <strong className="block">{metricValue(v.metric, v.value, v.unit)}</strong>
                  {v.partial && <span className="muted small block">so far today</span>}
                  {(devices.length > 1 || (perMetric.get(v.metric) ?? 0) > 1) && <span className="muted small block">{v.device}</span>}
                </span>
                <span className="synced-chevron" aria-hidden>
                  <Icon name="chevron" size={16} />
                </span>
              </button>
            </li>
          ))}
        </ul>
        {shown && <MetricDetail db={db} row={shown} day={day} onClose={() => setDetail(null)} />}
      </div>
    </section>
  );
}
