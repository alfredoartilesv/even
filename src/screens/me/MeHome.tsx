import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, localDateTimeToMs } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import { listWorkouts, type Workout } from "../../domain/me/workouts";
import { listWeighIns, type WeighIn } from "../../domain/me/weight";
import { changeWeighIn, undoWeighInChange } from "../../domain/me/weighIns";
import { addMeasurement, deleteMeasurement } from "../../domain/journal/entries";
import { timeZone, today } from "../../ui/common";
import { listGoals } from "../../domain/me/goals";
import { loadIdentity } from "../../domain/settings/profile";
import { aSpan, fmtDur, fmtPace, pace, paceAxis, PeriodBar, RunCard, type APeriod } from "./runParts";
import { ActivitiesDesk, WeightDesk } from "./MeDesk";
import { useDesk } from "../../ui/wide";
import { Scrub } from "../../ui/scrub";
import { Chart, DateTimeSheet, Title, fmtDM, fmtMonth, fmtShort, fmtSpan, fmtTime, fmtWeekday, int, Seg, Sheet, Svg, useSay } from "../../ui/kit";

/**
 * Me (2.0), opened from Today's photo: Activities and Weight, on the tab used last. Activities
 * shows each workout as a dot (distance across, pace up); a tap brings its numbers up from below.
 * Weight lists every weigh-in; a tap opens it to change or remove, and a change to a synced one
 * stays over the scale's value (domain/me/weight.ts).
 */

type MeTab = "activities" | "weight";
const KEY = "even.meTab";
const stored = (): MeTab => {
  try {
    return localStorage.getItem(KEY) === "weight" ? "weight" : "activities";
  } catch {
    return "activities";
  }
};

export function MeHome({
  db,
  version,
  accountName,
  onBack,
  onChanged,
}: {
  db: SqlDriver;
  version: number;
  accountName?: string | null;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [tab, setTabState] = useState<MeTab>(stored);
  const [name, setName] = useState<string | null>(null);
  const [adding, setAdding] = useState(0);
  const page = useRef<HTMLDivElement>(null);
  const desk = useDesk(page);
  useEffect(() => {
    void loadIdentity(db).then((i) => setName(i.name));
  }, [db, version]);
  const setTab = (t: MeTab) => {
    setTabState(t);
    try {
      localStorage.setItem(KEY, t);
    } catch {
      // Private mode: kept for this visit.
    }
  };
  return (
    <div className="v-page v-wide" ref={page}>
      <header className="v-pagebar">
        <div className="v-head">
          {/* On a wide screen the side menu holds this page: no way back, and the page is named as the menu names it. */}
          <button type="button" className="v-icon-btn narrow-only" aria-label="Back to Today" onClick={onBack} style={{ marginLeft: -10 }}>
            {Svg.back}
          </button>
          <Title>
            <span className="narrow-only">{(name ?? accountName ?? "You").split(" ")[0]}</span>
            <span className="wide-only">Activities and weight</span>
          </Title>
          {tab === "weight" && !desk && (
            <button type="button" className="v-text-btn" style={{ marginLeft: "auto", marginRight: 0 }} onClick={() => setAdding((n) => n + 1)}>
              Add weight
            </button>
          )}
        </div>
        <Seg
          label="Show"
          items={[
            { id: "activities", label: "Activities" },
            { id: "weight", label: "Weight" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </header>
      {tab === "activities" ? (
        desk ? (
          <ActivitiesDesk db={db} version={version} />
        ) : (
          <Activities db={db} version={version} />
        )
      ) : (
        <WeightView db={db} version={version} adding={adding} onChanged={onChanged} desk={desk} onAdd={() => setAdding((n) => n + 1)} />
      )}
    </div>
  );
}

// ---- Activities ----

const hm = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : `${Math.round(s / 60)} min`);

/** This month dark, the one before lighter, older grey: the canvas's December, Late November, Before. */
function dotTone(day: string, now: string): 0 | 1 | 2 {
  const m = now.slice(0, 7);
  if (day.startsWith(m)) return 0;
  const d = new Date(`${m}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return day.startsWith(d.toISOString().slice(0, 7)) ? 1 : 2;
}
const TONE = ["var(--v-blue)", "var(--v-blue-soft)", "var(--v-track-strong)"];
/** The four weeks of 4 weeks, oldest to latest, light to dark. */
const WEEK_TONE = ["var(--v-feel-2)", "var(--v-feel-3)", "var(--v-feel-4)", "var(--v-feel-5)"];
/**
 * Year: one shade a month, from amber for the oldest month shown through green to the
 * app's blue for the latest (the owner, 26 Dec 2026). Several hues, not one blue lighter and
 * darker, so neighbouring months still tell apart.
 */
const MONTH_STOPS = ["var(--v-meal-prep)", "var(--v-good)", "var(--v-blue)"];
function monthTone(i: number, n: number): string {
  const t = n <= 1 ? 1 : i / (n - 1);
  const at = t * (MONTH_STOPS.length - 1);
  const k = Math.min(MONTH_STOPS.length - 2, Math.floor(at));
  const p = Math.round((at - k) * 100);
  return `color-mix(in oklab, ${MONTH_STOPS[k + 1]} ${p}%, ${MONTH_STOPS[k]})`;
}
const monthName = (day: string) => new Date(`${day.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

const LOG_TICKS = [0.5, 1, 2, 3, 5, 7, 10, 15, 20, 30, 42, 50, 70, 100];

function Activities({ db, version }: { db: SqlDriver; version: number }) {
  const [period, setPeriod] = useState<APeriod>("year");
  const [back, setBack] = useState(0);
  const [list, setList] = useState<Workout[] | null>(null);
  const [open, setOpen] = useState<Workout | null>(null);
  // Year: a month picked in the legend shows its runs alone, the rest faded.
  const [month, setMonth] = useState<string | null>(null);
  const now = today();
  const span = aSpan(period, back, now);
  useEffect(() => {
    void listWorkouts(db, span.from, span.to).then((w) => setList([...w].sort((a, b) => (b.startMs ?? 0) - (a.startMs ?? 0) || b.day.localeCompare(a.day))));
  }, [db, version, span.from, span.to]);
  // The chart and the totals are runs, the sport the canvas draws: distance across, pace up.
  const runs = (list ?? []).filter((w) => w.sport === "running" && pace(w) !== null);
  const W = 320;
  const H = 250;
  // Distance on a log scale (the owner, 27 Dec): a 3 km and a 6 km run sit as far apart as a 10 km and a 20 km one,
  // so the short runs no longer bunch up at the left. Zoomed to the runs shown, with a little room on each side.
  const kms = runs.map((w) => Math.max(0.1, w.distanceM! / 1000));
  const kMin = Math.min(...kms);
  const kMax = Math.max(...kms);
  const pad = Math.max(0.04, (Math.log(kMax) - Math.log(kMin)) * 0.08);
  const kLo = Math.log(kMin) - pad;
  const kHi = Math.log(kMax) + pad;
  const pAxis = paceAxis(runs.map((w) => pace(w)!));
  const pLo = pAxis.lo;
  const pHi = pAxis.hi;
  const x = (km: number) => ((Math.log(Math.max(0.1, km)) - kLo) / (kHi - kLo || 1)) * (W - 30) + 15;
  const y = (p: number) => (pHi === pLo ? H / 2 : ((pAxis.at(p) - pLo) / (pHi - pLo)) * (H - 40) + 18);
  const km = runs.reduce((a, w) => a + w.distanceM! / 1000, 0);
  const time = runs.reduce((a, w) => a + (w.durationS ?? 0), 0);
  const longest = runs.reduce<Workout | null>((a, w) => (!a || w.distanceM! > a.distanceM! ? w : a), null);
  const firstDay = runs.length ? runs[runs.length - 1].day : null;
  // 4 weeks is coloured week by week, the latest darkest; 7 days this month against older (the owner, 23 Dec); Year one shade a month.
  const byWeek = period === "28";
  const byMonth = period === "year";
  const weekOf = (day: string) => Math.min(3, Math.floor((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${span.from}T12:00:00Z`)) / (7 * 86_400_000)));
  const monthsShown = [...new Set(runs.map((w) => w.day.slice(0, 7)))].sort();
  const color = (w: Workout) =>
    byWeek ? WEEK_TONE[weekOf(w.day)] : byMonth ? monthTone(monthsShown.indexOf(w.day.slice(0, 7)), monthsShown.length) : TONE[dotTone(w.day, now)];
  const picked = byMonth && month && monthsShown.includes(month) ? month : null;
  // Older runs first, so the later, darker ones sit on top; a picked month on top of all.
  const drawn = [...runs].sort((a, b) => Number(a.day.slice(0, 7) === picked) - Number(b.day.slice(0, 7) === picked) || a.day.localeCompare(b.day));
  const tones = [...new Set(runs.map((w) => dotTone(w.day, now)))].sort();
  const weeksShown = [...new Set(runs.map((w) => weekOf(w.day)))].sort().reverse();
  const label = period === "year" ? span.from.slice(0, 4) : fmtSpan(span.from, span.to);
  // Round distances that fit the zoom, spread out on the log axis, at most 4.
  const fit = LOG_TICKS.filter((t) => Math.log(t) >= kLo && Math.log(t) <= kHi);
  const ticks =
    fit.length >= 2 ? fit.filter((_, i, a) => a.length <= 4 || i % Math.ceil(a.length / 4) === 0) : [kMin, kMax].map((k) => Math.round(k * 10) / 10);
  const months: { m: string; list: Workout[] }[] = [];
  for (const w of runs) {
    const m = w.day.slice(0, 7);
    if (months[months.length - 1]?.m !== m) months.push({ m, list: [] });
    months[months.length - 1].list.push(w);
  }
  return (
    <>
      <PeriodBar
        period={period}
        label={label}
        back={back}
        onPeriod={(p) => (setPeriod(p), setBack(0), setOpen(null), setMonth(null))}
        onBack={(b) => (setBack(b), setOpen(null), setMonth(null))}
      />
      {list === null ? (
        <p className="v-empty">Loading</p>
      ) : runs.length === 0 ? (
        <p className="v-empty">No runs in this time.</p>
      ) : (
        <div className="v-cols v-cols-main">
          <section className="v-section v-col" aria-label="Runs">
            <div>
              <span className="v-big">{km >= 100 ? int(km) : km.toFixed(1)}</span> km
            </div>
            <p className="v-muted" style={{ margin: "2px 0 10px", fontSize: 14 }}>
              {runs.length} {runs.length === 1 ? "run" : "runs"}
              {period === "year" && firstDay ? ` since ${fmtDM(firstDay)}` : ""}, {hm(time)}
            </p>
            <div className="v-run-chart">
              <span className="v-muted v-run-faster">Faster</span>
              <span className="v-muted v-run-longer">Longer</span>
              <Chart w={W} h={H} group label="Each dot is a run: higher is faster, further right is longer">
                <rect x="0" y="0" width={W} height={H} fill="transparent" onClick={() => setOpen(null)} />
                {drawn.map((w) => {
                  const cx = x(w.distanceM! / 1000);
                  const cy = y(pace(w)!);
                  const on = open?.key === w.key;
                  return (
                    <g
                      key={w.key}
                      role="button"
                      tabIndex={0}
                      aria-label={`Run, ${fmtShort(w.day)}, ${(w.distanceM! / 1000).toFixed(1)} km`}
                      aria-pressed={on}
                      onClick={() => setOpen(on ? null : w)}
                      onKeyDown={(e) => e.key === "Enter" && setOpen(on ? null : w)}
                      style={{ cursor: "pointer" }}
                    >
                      <circle cx={cx} cy={cy} r="16" fill="transparent" />
                      {(on || (!open && w.key === longest?.key)) && <circle cx={cx} cy={cy} r="9" fill="none" stroke="var(--v-ink)" strokeWidth="2" />}
                      <circle
                        cx={cx}
                        cy={cy}
                        r="5"
                        fill={pAxis.out(pace(w)!) ? "none" : color(w)}
                        stroke={color(w)}
                        strokeWidth="2"
                        opacity={picked && w.day.slice(0, 7) !== picked ? 0.15 : 1}
                      />
                    </g>
                  );
                })}
              </Chart>
            </div>
            <div className="v-run-axis v-muted">
              {ticks.map((t) => (
                <span key={t} style={{ left: `${(x(t) / W) * 100}%` }}>
                  {t} km
                </span>
              ))}
            </div>
            <div className="v-legend" style={{ marginTop: 10 }}>
              {byMonth
                ? monthsShown.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className="v-legend-btn"
                      aria-pressed={picked === m}
                      onClick={() => setMonth(picked === m ? null : m)}
                      style={{ opacity: picked && picked !== m ? 0.5 : 1 }}
                    >
                      <i className="v-key" style={{ background: monthTone(monthsShown.indexOf(m), monthsShown.length), borderRadius: "50%" }} />
                      {monthName(`${m}-01`).slice(0, 3)}
                    </button>
                  ))
                : byWeek
                  ? weeksShown.map((i) => (
                      <span key={i}>
                        <i className="v-key" style={{ background: WEEK_TONE[i], borderRadius: "50%" }} />
                        {i === 3 ? "Latest week" : `From ${fmtDM(addDays(span.from, i * 7))}`}
                      </span>
                    ))
                  : tones.map((t) => (
                      <span key={t}>
                        <i className="v-key" style={{ background: TONE[t], borderRadius: "50%" }} />
                        {t === 0 ? monthName(now) : t === 1 ? `Late ${monthName(addDays(`${now.slice(0, 7)}-01`, -1))}` : "Before"}
                      </span>
                    ))}
            </div>
          </section>
          <div className="v-col">
            {open && <RunCard w={open} onClose={() => setOpen(null)} />}
            {/* Every run of the time shown, month by month: it follows the period and the arrows. */}
            {months.map((g) => (
              <section key={g.m} aria-label={monthName(`${g.m}-01`)} className="v-run-month">
                <div className="v-h-row" style={{ margin: "14px 0 2px" }}>
                  <h2 className="v-h2" style={{ margin: 0 }}>
                    {monthName(`${g.m}-01`)}
                  </h2>
                  <span className="v-muted v-small">
                    {g.list.length} {g.list.length === 1 ? "run" : "runs"}, {int(g.list.reduce((a, w) => a + w.distanceM! / 1000, 0))} km
                  </span>
                </div>
                {g.list.map((w) => (
                  <button
                    key={w.key}
                    type="button"
                    className="v-run-row"
                    aria-pressed={open?.key === w.key}
                    onClick={() => setOpen(open?.key === w.key ? null : w)}
                  >
                    <span>
                      {fmtWeekday(w.day)} {fmtDM(w.day)}
                      <span className="v-muted" style={{ display: "block", fontSize: 12 }}>
                        Run, {w.durationS ? fmtDur(w.durationS) : ""} at {fmtPace(pace(w)!)}
                      </span>
                    </span>
                    <b>{(w.distanceM! / 1000).toFixed(1)} km</b>
                    <span className="v-chev">{Svg.chev}</span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

// ---- Weight ----

type WPeriod = "month" | "year";

/** A month or a calendar year, `back` steps before this one; this one ends today. */
function wSpan(period: WPeriod, back: number, now: string): { from: string; to: string } {
  if (period === "year") {
    const y = Number(now.slice(0, 4)) - back;
    return { from: `${y}-01-01`, to: back ? `${y}-12-31` : now };
  }
  const d = new Date(`${now.slice(0, 7)}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - back);
  const m = d.toISOString().slice(0, 7);
  const days = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  return { from: `${m}-01`, to: back ? `${m}-${String(days).padStart(2, "0")}` : now };
}

function WeightView({
  db,
  version,
  adding,
  onChanged,
  desk,
  onAdd,
}: {
  db: SqlDriver;
  version: number;
  adding: number;
  onChanged: () => void;
  /** On a computer: Weight C (MeDesk), for the month or year picked. */
  desk: boolean;
  onAdd: () => void;
}) {
  const say = useSay();
  const [period, setPeriod] = useState<WPeriod>("year");
  const [back, setBack] = useState(0);
  const [list, setList] = useState<WeighIn[] | null>(null);
  const [before, setBefore] = useState<WeighIn | null>(null);
  const [goal, setGoal] = useState<number | null>(null);
  const [editing, setEditing] = useState<WeighIn | "new" | null>(null);
  const [local, setLocal] = useState(0);
  const now = today();
  const span = wSpan(period, back, now);
  const load = useCallback(() => {
    void listWeighIns(db, span.from, span.to).then(setList);
    // The weigh-in before the span, so the first row also shows its change.
    void listWeighIns(db, addDays(span.from, -400), addDays(span.from, -1)).then((w) => setBefore(w[w.length - 1] ?? null));
    void listGoals(db, now).then((g) => {
      const w = g.find((x) => x.metric !== null && /weight/i.test(x.metric) && x.targetNum !== null);
      setGoal(w ? (w.targetNum! > 1000 ? w.targetNum! / 1000 : w.targetNum!) : null);
    });
  }, [db, span.from, span.to, now]);
  useEffect(load, [load, version, local]);
  useEffect(() => {
    if (adding) setEditing("new");
  }, [adding]);
  const changed = () => {
    setLocal((n) => n + 1);
    onChanged();
  };
  const pts = list ?? [];
  const W = 320;
  const H = 170;
  const kgs = pts.map((p) => p.kg);
  const hiP = pts.reduce<WeighIn | null>((a, p) => (!a || p.kg > a.kg ? p : a), null);
  const loP = pts.reduce<WeighIn | null>((a, p) => (!a || p.kg < a.kg ? p : a), null);
  const lo = Math.min(...kgs, goal ?? Infinity) - 0.3;
  const hi = Math.max(...kgs) + 0.3;
  const t0 = pts[0]?.atMs ?? 0;
  const t1 = Math.max(pts[pts.length - 1]?.atMs ?? 1, t0 + 1);
  const x = (t: number) => ((t - t0) / (t1 - t0)) * (W - 24) + 12;
  const y = (kg: number) => H - 8 - ((kg - lo) / (hi - lo || 1)) * (H - 28);
  // A finger along the line picks the weigh-in nearest to it in time; slid to the end it is the latest again.
  const [pickAt, setPickAt] = useState<number | null>(null);
  const picked =
    pickAt === null || !pts.length
      ? null
      : pts.reduce((a, p) => (Math.abs(p.atMs - (t0 + (pickAt / 100) * (t1 - t0))) < Math.abs(a.atMs - (t0 + (pickAt / 100) * (t1 - t0))) ? p : a), pts[0]);
  const latest = pts[pts.length - 1];
  const label = period === "year" ? span.from.slice(0, 4) : fmtMonth(span.from.slice(0, 7));
  const rows = [...pts].reverse();
  const prevOf = (i: number) => rows[i + 1] ?? before;
  const bar = (
    <>
      <Seg
        label="Period"
        items={[
          { id: "month", label: "Month" },
          { id: "year", label: "Year" },
        ]}
        value={period}
        onChange={(p) => (setPeriod(p), setBack(0))}
      />
      <div className="v-datebar">
        <button type="button" className="v-icon-btn" aria-label={period === "month" ? "Previous month" : "Previous year"} onClick={() => setBack(back + 1)}>
          {Svg.back}
        </button>
        <span className="v-date">
          {Svg.cal}
          {label}
        </span>
        <button
          type="button"
          className="v-icon-btn"
          aria-label={period === "month" ? "Next month" : "Next year"}
          disabled={back === 0}
          onClick={() => setBack(back - 1)}
        >
          {Svg.next}
        </button>
      </div>
    </>
  );
  const sheet = (
    <>
      {editing && (
        <WeighInSheet
          w={editing === "new" ? null : editing}
          last={latest?.kg ?? before?.kg ?? null}
          onClose={() => setEditing(null)}
          onSave={async (kg, atMs) => {
            const tz = timeZone();
            if (editing === "new") {
              const id = await addMeasurement(db, { kind: "weight", value: kg, unit: "kg", atMs, timeZone: tz });
              say(`${kg.toFixed(1)} kg saved`, async () => {
                await deleteMeasurement(db, id);
                changed();
              });
            } else {
              const u = await changeWeighIn(db, editing.key, { kg, atMs, timeZone: tz });
              say("Saved", async () => {
                await undoWeighInChange(db, u);
                changed();
              });
            }
            setEditing(null);
            changed();
          }}
          onRemove={
            editing === "new"
              ? undefined
              : async () => {
                  const u = await changeWeighIn(db, editing.key, null);
                  setEditing(null);
                  changed();
                  say("Removed", async () => {
                    await undoWeighInChange(db, u);
                    changed();
                  });
                }
          }
        />
      )}
    </>
  );
  if (desk)
    return (
      <>
        <div className="v-desk-period">{bar}</div>
        <WeightDesk pts={pts} before={before} goal={goal} label={label} onAdd={onAdd} onEdit={setEditing} />
        {sheet}
      </>
    );
  return (
    <>
      {bar}
      <div className="v-cols v-cols-main">
        <section className="v-section v-col" aria-label="Weight">
          <div>
            <span className="v-big">{picked ? picked.kg.toFixed(1) : latest ? latest.kg.toFixed(1) : "–"}</span> kg
          </div>
          {picked ? (
            <p className="v-muted" style={{ margin: "2px 0 10px", fontSize: 14 }}>
              On {fmtWeekday(picked.day)} {fmtDM(picked.day)}.
            </p>
          ) : (
            latest && (
              <p className="v-muted" style={{ margin: "2px 0 10px", fontSize: 14 }}>
                On {fmtDM(latest.day)}.
                {goal !== null && Math.abs(latest.kg - goal) >= 0.05 ? ` ${Math.abs(latest.kg - goal).toFixed(1)} kg to ${int(goal)}` : ""}
              </p>
            )
          )}
          {pts.length > 0 && (
            <>
              <div className="v-scrub-wrap">
                <Chart w={W} h={H} label={`Weight from ${pts[0].kg.toFixed(1)} to ${latest!.kg.toFixed(1)} kg`}>
                  {picked && <line x1={x(picked.atMs)} x2={x(picked.atMs)} y1="0" y2={H} stroke="var(--v-ink)" strokeWidth="1" />}
                  {picked && <circle cx={x(picked.atMs)} cy={y(picked.kg)} r="6" fill="none" stroke="var(--v-ink)" strokeWidth="2" />}
                  {goal !== null && (
                    <>
                      <line x1="0" x2={W} y1={y(goal)} y2={y(goal)} stroke="var(--v-ink)" strokeDasharray="2 4" strokeWidth="1.5" />
                      <text x="0" y={y(goal) - 5} fontSize="10" fill="var(--v-ink)">
                        Goal {int(goal)} kg
                      </text>
                    </>
                  )}
                  <path
                    d={pts.map((p, i) => `${i ? "L" : "M"}${x(p.atMs).toFixed(1)},${y(p.kg).toFixed(1)}`).join(" ")}
                    fill="none"
                    stroke="var(--v-ink)"
                    strokeWidth="2"
                  />
                  {pts.map((p) => (
                    <circle key={p.key} cx={x(p.atMs)} cy={y(p.kg)} r="3.5" fill="var(--v-ink)" />
                  ))}
                  {hiP && (
                    <text x={Math.min(Math.max(x(hiP.atMs), 12), W - 12)} y={y(hiP.kg) - 8} fontSize="10" textAnchor="middle" fill="var(--v-ink)">
                      {hiP.kg.toFixed(1)}
                    </text>
                  )}
                  {loP && loP !== hiP && (
                    <text x={Math.min(Math.max(x(loP.atMs), 12), W - 12)} y={y(loP.kg) - 8} fontSize="10" textAnchor="middle" fill="var(--v-ink)">
                      {loP.kg.toFixed(1)}
                    </text>
                  )}
                </Chart>
                <Scrub
                  steps={101}
                  value={pickAt}
                  onChange={setPickAt}
                  label="Pick a weigh-in on the line"
                  text={picked ? `${fmtDM(picked.day)}: ${picked.kg.toFixed(1)} kg` : undefined}
                />
              </div>
              <div className="v-muted v-small" style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
                <span>{fmtDM(pts[0].day)}</span>
                <span>{latest!.day === now ? "Today" : fmtDM(latest!.day)}</span>
              </div>
            </>
          )}
        </section>
        <section className="v-col" aria-label="Weigh-ins">
          <h2 className="v-h2" style={{ marginTop: 12 }}>
            Weigh-ins
          </h2>
          {list === null ? (
            <p className="v-empty">Loading</p>
          ) : list.length === 0 ? (
            <p className="v-empty">No weigh-ins in this time.</p>
          ) : (
            <ul className="v-list">
              {rows.map((w, i) => {
                const p = prevOf(i);
                const d = p ? Math.round((w.kg - p.kg) * 10) / 10 : null;
                return (
                  <li key={w.key}>
                    <button type="button" className="v-list-btn v-weigh-row" onClick={() => setEditing(w)}>
                      <span>{w.day === now ? "Today" : `${fmtWeekday(w.day)} ${fmtDM(w.day)}`}</span>
                      <b>{w.kg.toFixed(1)}</b>
                      <span className="v-muted">{d === null ? "" : d > 0 ? `+${d.toFixed(1)}` : d === 0 ? "0" : `−${(-d).toFixed(1)}`}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      {sheet}
    </>
  );
}

const hhmm = (ms: number) => fmtTime(ms);

function WeighInSheet({
  w,
  last,
  onSave,
  onRemove,
  onClose,
}: {
  w: WeighIn | null;
  /** A new one starts at the last weight, the canvas's − 84.5 +. */
  last: number | null;
  onSave: (kg: number, atMs: number) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const now = Date.now();
  const [kg, setKg] = useState(w ? w.kg.toFixed(1) : last !== null ? last.toFixed(1) : "");
  const [day, setDay] = useState(w?.day ?? today());
  const [time, setTime] = useState(hhmm(w?.atMs ?? now));
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const v = Number(kg.replace(",", "."));
  const ok = Number.isFinite(v) && v >= 20 && v <= 400;
  const step = (d: number) => setKg((Math.round(((ok ? v : (last ?? 70)) + d) * 10) / 10).toFixed(1));
  if (picking)
    return (
      <DateTimeSheet
        title="When"
        day={day}
        time={time}
        min="2000-01-01"
        max={today()}
        today={today()}
        onClose={() => setPicking(false)}
        onSave={(d, t) => {
          setDay(d);
          setTime(t);
          setPicking(false);
        }}
      />
    );
  return (
    <Sheet title={w ? "Weigh-in" : "Add weight"} onClose={onClose}>
      <div className="v-kg-step">
        <button type="button" className="v-btn-2" aria-label="100 g less" onClick={() => step(-0.1)}>
          −
        </button>
        <input className="v-kg-input" inputMode="decimal" aria-label="Kilos" value={kg} onChange={(e) => setKg(e.target.value)} />
        <button type="button" className="v-btn-2" aria-label="100 g more" onClick={() => step(0.1)}>
          +
        </button>
      </div>
      <button type="button" className="v-when" style={{ marginTop: 12 }} onClick={() => setPicking(true)}>
        <span>
          {day === today() ? "Today" : `${fmtWeekday(day)} ${fmtDM(day)}`}, {time}
        </span>
        {Svg.clock}
      </button>
      {error && (
        <p role="alert" style={{ color: "var(--v-danger)" }}>
          {error}
        </p>
      )}
      <button
        type="button"
        className="v-btn v-wide"
        style={{ marginTop: 12 }}
        disabled={!ok}
        onClick={() => {
          try {
            onSave(v, localDateTimeToMs(day, time, timeZone()).ms);
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not save it");
          }
        }}
      >
        Save
      </button>
      {onRemove && (
        <button type="button" className="v-btn-2 v-wide" style={{ marginTop: 10 }} onClick={onRemove}>
          Remove
        </button>
      )}
    </Sheet>
  );
}
