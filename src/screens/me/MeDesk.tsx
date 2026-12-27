import { useEffect, useState } from "react";
import { addDays } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import { listWorkouts, weekOf, weeklyVolume, type Workout } from "../../domain/me/workouts";
import { SPORT_LABEL } from "../../domain/me/sports";
import type { WeighIn } from "../../domain/me/weight";
import { today } from "../../ui/common";
import { DeskBars, DeskCard, DeskLine } from "../../ui/desk";
import { Chart, fmtDM, fmtMonth, fmtSpan, fmtWeekday, int } from "../../ui/kit";
import { aSpan, fmtDur, fmtPace, pace, paceAxis, PeriodBar, RunCard, type APeriod } from "./runParts";

/**
 * Activities and weight on a computer (web canvas, 24 Dec 2026: Activities C and Weight C). The
 * phone keeps MeHome's own layout; these only show inside the web app on a wide window.
 */

const MONTH_LETTERS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const km = (w: Workout) => (w.distanceM ?? 0) / 1000;
const monthsOf = (year: string) => MONTH_LETTERS.map((_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);

/**
 * Activities C: every run of the time picked as a dot, its sessions and its total; 12 weeks of
 * distance and the year's records stay put whatever is picked.
 */
export function ActivitiesDesk({ db, version }: { db: SqlDriver; version: number }) {
  const now = today();
  const year = now.slice(0, 4);
  const [period, setPeriod] = useState<APeriod>("year");
  const [back, setBack] = useState(0);
  const span = aSpan(period, back, now);
  const from = [`${year}-01-01`, addDays(weekOf(now), -77), span.from].sort()[0];
  const [list, setList] = useState<Workout[] | null>(null);
  const [open, setOpen] = useState<Workout | null>(null);
  useEffect(() => {
    void listWorkouts(db, from, now).then((w) => setList([...w].sort((a, b) => (b.startMs ?? 0) - (a.startMs ?? 0) || b.day.localeCompare(a.day))));
  }, [db, version, from, now]);
  if (list === null) return <p className="v-empty">Loading</p>;
  const runs = list.filter((w) => w.sport === "running" && pace(w) !== null);
  const yearRuns = runs.filter((w) => w.day.startsWith(year));
  const inSpan = (w: Workout) => w.day >= span.from && w.day <= span.to;
  const shown = list.filter(inSpan);
  const spanRuns = runs.filter(inSpan);
  const spanKm = spanRuns.reduce((a, w) => a + km(w), 0);
  const label = period === "year" ? span.from.slice(0, 4) : fmtSpan(span.from, span.to);
  // The total's bars: a year by month, 4 weeks by week, 7 days by day.
  const kmOn = (d0: string, d1: string) => spanRuns.filter((w) => w.day >= d0 && w.day <= d1).reduce((a, w) => a + km(w), 0);
  const spanBars =
    period === "year"
      ? { values: monthsOf(span.from.slice(0, 4)).map((m) => kmOn(`${m}-01`, `${m}-31`)), labels: MONTH_LETTERS }
      : period === "28"
        ? {
            values: [0, 1, 2, 3].map((i) => kmOn(addDays(span.from, i * 7), addDays(span.from, i * 7 + 6))),
            labels: [0, 1, 2, 3].map((i) => fmtDM(addDays(span.from, i * 7))),
          }
        : {
            values: [0, 1, 2, 3, 4, 5, 6].map((i) => kmOn(addDays(span.from, i), addDays(span.from, i))),
            labels: [0, 1, 2, 3, 4, 5, 6].map((i) => fmtWeekday(addDays(span.from, i)).slice(0, 1)),
          };
  const weeks = weeklyVolume(runs, now, 12);
  const months = monthsOf(year);
  const byMonth = months.map((m) => yearRuns.filter((w) => w.day.startsWith(m)).reduce((a, w) => a + km(w), 0));
  // Records of the year: the quickest pace over 5 km or more, the longest run, the most in a week and in a month.
  const fives = yearRuns.filter((w) => km(w) >= 5);
  const fastest = fives.reduce<Workout | null>((a, w) => (!a || pace(w)! < pace(a)! ? w : a), null);
  const longest = yearRuns.reduce<Workout | null>((a, w) => (!a || km(w) > km(a) ? w : a), null);
  const weekKm = new Map<string, number>();
  for (const w of yearRuns) weekKm.set(weekOf(w.day), (weekKm.get(weekOf(w.day)) ?? 0) + km(w));
  const bestWeek = Math.max(0, ...weekKm.values());
  const bestMonth = Math.max(0, ...byMonth);

  // The scatter: distance across on a log scale (as on the phone, 27 Dec), pace up (faster higher), newer runs darker.
  const W = 520;
  const H = 230;
  const dots = spanRuns.slice(0, 160);
  const ks = dots.map((w) => Math.log(Math.max(0.1, km(w))));
  const pAxis = paceAxis(dots.map((w) => pace(w)!));
  const k0 = Math.min(...ks) - 0.06;
  const k1 = Math.max(...ks) + 0.06;
  const p0 = pAxis.lo;
  const p1 = pAxis.hi;
  const x = (k: number) => 14 + ((Math.log(Math.max(0.1, k)) - k0) / (k1 - k0 || 1)) * (W - 28);
  const y = (p: number) => 14 + ((pAxis.at(p) - p0) / (p1 - p0 || 1)) * (H - 28);
  const age = (w: Workout) => (Date.parse(`${now}T12:00:00Z`) - Date.parse(`${w.day}T12:00:00Z`)) / 86_400_000;
  const tone = (w: Workout) => (age(w) <= 31 ? "var(--v-blue)" : age(w) <= 92 ? "var(--v-blue-soft)" : "var(--v-track-strong)");

  return (
    <div className="v-desk">
      <div className="v-desk-period">
        <PeriodBar
          period={period}
          label={label}
          back={back}
          onPeriod={(p) => (setPeriod(p), setBack(0), setOpen(null))}
          onBack={(b) => (setBack(b), setOpen(null))}
        />
      </div>
      <div className="v-desk-two">
        <DeskCard title="Every run" note={`${label}: distance across, faster higher, newer darker`}>
          {dots.length === 0 ? (
            <p className="v-muted v-small">No runs in this time.</p>
          ) : (
            <Chart w={W} h={H} group label="Each dot is a run: higher is faster, further right is longer" style={{ width: "100%", height: "auto" }}>
              {dots.map((w) => {
                const on = open?.key === w.key;
                return (
                  <g
                    key={w.key}
                    role="button"
                    tabIndex={0}
                    aria-label={`Run, ${fmtDM(w.day)}, ${km(w).toFixed(1)} km`}
                    aria-pressed={on}
                    onClick={() => setOpen(on ? null : w)}
                    onKeyDown={(e) => e.key === "Enter" && setOpen(on ? null : w)}
                    style={{ cursor: "pointer" }}
                  >
                    <circle cx={x(km(w))} cy={y(pace(w)!)} r="12" fill="transparent" />
                    {on && <circle cx={x(km(w))} cy={y(pace(w)!)} r="8" fill="none" stroke="var(--v-ink)" strokeWidth="2" />}
                    <circle cx={x(km(w))} cy={y(pace(w)!)} r="4.5" fill={pAxis.out(pace(w)!) ? "none" : tone(w)} stroke={tone(w)} strokeWidth="1.5" />
                  </g>
                );
              })}
            </Chart>
          )}
        </DeskCard>
        <DeskCard title="Distance, 12 weeks" note="km of running a week">
          <DeskBars
            values={weeks.map((v) => v.distanceM / 1000)}
            labels={weeks.map((v, i) => (i % 3 === 0 ? fmtDM(v.week) : ""))}
            label="Running distance each of the last 12 weeks"
            color="var(--v-good)"
            height={200}
          />
        </DeskCard>
      </div>
      <div className="v-desk-row3">
        <DeskCard title="Activities">
          {open && <RunCard w={open} onClose={() => setOpen(null)} />}
          {shown.slice(0, 6).map((w) => {
            const p = pace(w);
            return (
              <button
                key={w.key}
                type="button"
                className="v-desk-line"
                aria-pressed={open?.key === w.key}
                onClick={() => setOpen(open?.key === w.key ? null : w)}
              >
                <span>
                  <b>
                    {fmtWeekday(w.day)} {fmtDM(w.day)}
                  </b>
                  <span className="v-muted v-small">
                    {" "}
                    · {SPORT_LABEL[w.sport] ?? "Workout"}
                    {p !== null ? `, ${fmtPace(p)}` : w.kcal !== null ? `, ${int(w.kcal)} kcal` : ""}
                  </span>
                </span>
                <b>{w.distanceM && w.distanceM > 200 ? `${km(w).toFixed(1)} km` : w.durationS ? fmtDur(w.durationS) : ""}</b>
              </button>
            );
          })}
          {shown.length === 0 && <p className="v-muted v-small">No activities in this time.</p>}
        </DeskCard>
        <DeskCard title={period === "year" ? "Year" : period === "7" ? "7 days" : "4 weeks"} note={label}>
          <span className="v-desk-big">{spanKm >= 100 ? int(spanKm) : spanKm.toFixed(1)} km</span>
          <span className="v-muted v-small">
            {spanRuns.length} {spanRuns.length === 1 ? "run" : "runs"}, {fmtDur(spanRuns.reduce((t, w) => t + (w.durationS ?? 0), 0))}
          </span>
          <DeskBars values={spanBars.values} labels={spanBars.labels} label={`Running distance in ${label}`} color="var(--v-good)" height={90} />
        </DeskCard>
        <DeskCard title="Records" note={year}>
          {(
            [
              ["Fastest, 5 km or more", fastest ? fmtPace(pace(fastest)!) : "–"],
              ["Longest", longest ? `${km(longest).toFixed(1)} km` : "–"],
              ["Most in a week", bestWeek ? `${int(bestWeek)} km` : "–"],
              ["Most in a month", bestMonth ? `${int(bestMonth)} km` : "–"],
            ] as const
          ).map(([l, v]) => (
            <div key={l} className="v-desk-line">
              <span>{l}</span>
              <b>{v}</b>
            </div>
          ))}
        </DeskCard>
      </div>
    </div>
  );
}

/** Weight C: the goal first (today's weight, the change this year, how far to the goal), then the year. */
export function WeightDesk({
  pts,
  before,
  goal,
  label,
  onAdd,
  onEdit,
}: {
  /** The weigh-ins of the month or year picked, oldest first. */
  pts: WeighIn[];
  /** That month or year, as the date bar names it. */
  label: string;
  before: WeighIn | null;
  goal: number | null;
  onAdd: () => void;
  onEdit: (w: WeighIn) => void;
}) {
  const now = today();
  const year = label.length === 4 ? label : null;
  const latest = pts[pts.length - 1] ?? null;
  const first = pts[0] ?? null;
  const change = latest && first ? latest.kg - first.kg : null;
  const toward = latest && first && goal !== null && first.kg !== goal ? Math.max(0, Math.min(1, (first.kg - latest.kg) / (first.kg - goal))) : null;
  const months = monthsOf(year ?? now.slice(0, 4));
  const avg = months.map((m) => {
    const ms = pts.filter((p) => p.day.startsWith(m));
    return ms.length ? ms.reduce((a, p) => a + p.kg, 0) / ms.length : null;
  });
  // Each month's change, from its first weigh-in to its last: down is good, up is drawn darker.
  const delta = months.map((m) => {
    const ms = pts.filter((p) => p.day.startsWith(m));
    return ms.length >= 2 ? ms[ms.length - 1].kg - ms[0].kg : null;
  });
  const all = [...pts].reverse();
  const sign = (d: number) => (d > 0 ? `+${d.toFixed(1)}` : d === 0 ? "0" : `−${(-d).toFixed(1)}`);
  return (
    <div className="v-desk v-desk-weight">
      <div className="v-desk-card">
        <span className="v-muted">{latest ? (latest.day === now ? "Today" : `${fmtWeekday(latest.day)} ${fmtDM(latest.day)}`) : "No weigh-ins"}</span>
        <span className="v-desk-kg">
          {latest ? latest.kg.toFixed(1) : "–"}
          <small> kg</small>
        </span>
        {change !== null && (
          <b className={change <= 0 ? "v-desk-good" : "v-desk-warn"}>
            {sign(Math.round(change * 10) / 10)} kg {year === now.slice(0, 4) ? "this year" : `in ${label}`}
          </b>
        )}
        {toward !== null && goal !== null && first && latest && (
          <>
            <div className="v-desk-goalbar" aria-hidden>
              <span style={{ width: `${toward * 100}%` }} />
            </div>
            <span className="v-muted v-small">
              {first.kg.toFixed(1)} → {latest.kg.toFixed(1)}, goal {goal.toFixed(1)}: {int(toward * 100)}% of the way
            </span>
          </>
        )}
        <button type="button" className="v-btn v-wide" style={{ marginTop: 14 }} onClick={onAdd}>
          Add weight
        </button>
      </div>
      <div className="v-desk-weight-main">
        <DeskCard title="Weight" note={`kg, ${label}`}>
          {year && avg.filter((v) => v !== null).length >= 3 ? (
            <DeskLine
              values={avg}
              labels={MONTH_LETTERS}
              names={months.map((m) => fmtMonth(m))}
              fmt={(v) => `${v.toFixed(1)} kg`}
              label={`Average weight each month of ${year}`}
              target={goal}
              fill
              height={200}
            />
          ) : (
            // A year only just begun: every weigh-in, until there are three months to average.
            <DeskLine
              values={pts.map((p) => p.kg)}
              labels={first && latest ? [fmtDM(first.day), fmtDM(latest.day)] : []}
              names={pts.map((p) => `${fmtWeekday(p.day)} ${fmtDM(p.day)}`)}
              fmt={(v) => `${v.toFixed(1)} kg`}
              label={`Every weigh-in of ${label}`}
              target={goal}
              fill
              height={200}
            />
          )}
        </DeskCard>
        <div className={year ? "v-desk-two" : undefined}>
          <DeskCard title="Weigh-ins">
            {all.slice(0, 8).map((w, i) => {
              const p = all[i + 1] ?? before;
              const d = p ? Math.round((w.kg - p.kg) * 10) / 10 : null;
              return (
                <button key={w.key} type="button" className="v-desk-line" onClick={() => onEdit(w)}>
                  <span>{w.day === now ? "Today" : `${fmtWeekday(w.day)} ${fmtDM(w.day)}`}</span>
                  <span>
                    <b>{w.kg.toFixed(1)}</b> <span className="v-muted">{d === null ? "" : sign(d)}</span>
                  </span>
                </button>
              );
            })}
            {all.length === 0 && <p className="v-muted v-small">No weigh-ins in this time.</p>}
          </DeskCard>
          {year && (
            <DeskCard title="Change a month" note="kg, first to last weigh-in">
              <DeskBars
                values={delta.map((d) => (d === null ? null : Math.abs(d)))}
                colors={delta.map((d) => (d !== null && d > 0 ? "var(--v-over)" : "var(--v-good)"))}
                labels={MONTH_LETTERS}
                label="How much the weight moved each month, green down, orange up"
                height={130}
              />
            </DeskCard>
          )}
        </div>
      </div>
    </div>
  );
}
