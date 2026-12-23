import { useCallback, useEffect, useState } from "react";
import { addDays, localDateTimeToMs } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import { listWorkouts, type Workout } from "../../domain/me/workouts";
import { SPORT_LABEL } from "../../domain/me/sports";
import { listWeighIns, type WeighIn } from "../../domain/me/weight";
import { changeWeighIn, undoWeighInChange } from "../../domain/me/weighIns";
import { addMeasurement, deleteMeasurement } from "../../domain/journal/entries";
import { timeZone, today } from "../../ui/common";
import { Chart, DateTimeSheet, Title, fmtDM, fmtShort, fmtTime, int, Seg, Sheet, Svg, useSay } from "../../ui/kit";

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

export function MeHome({ db, version, onBack, onChanged }: { db: SqlDriver; version: number; onBack: () => void; onChanged: () => void }) {
  const [tab, setTabState] = useState<MeTab>(stored);
  const setTab = (t: MeTab) => {
    setTabState(t);
    try {
      localStorage.setItem(KEY, t);
    } catch {
      // Private mode: kept for this visit.
    }
  };
  return (
    <div className="v-page v-wide">
      <header className="v-pagebar">
        <div className="v-head">
          <button type="button" className="v-icon-btn" aria-label="Back to Today" onClick={onBack} style={{ marginLeft: -10 }}>
            {Svg.back}
          </button>
          <Title>{tab === "activities" ? "Activities" : "Weight"}</Title>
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
      {tab === "activities" ? <Activities db={db} version={version} /> : <WeightView db={db} version={version} onChanged={onChanged} />}
    </div>
  );
}

// ---- Activities ----

type APeriod = "7" | "28" | "year";

const pace = (w: Workout) => (w.distanceM && w.durationS && w.distanceM > 200 ? (w.movingS ?? w.durationS) / 60 / (w.distanceM / 1000) : null);
const fmtPace = (minPerKm: number) => `${Math.floor(minPerKm)}:${String(Math.round((minPerKm % 1) * 60) % 60).padStart(2, "0")} /km`;
const fmtDur = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")}` : `${Math.round(s / 60)} min`);

function Activities({ db, version }: { db: SqlDriver; version: number }) {
  const [period, setPeriod] = useState<APeriod>("28");
  const [list, setList] = useState<Workout[] | null>(null);
  const [open, setOpen] = useState<Workout | null>(null);
  useEffect(() => {
    const to = today();
    const from = period === "year" ? `${to.slice(0, 4)}-01-01` : addDays(to, period === "7" ? -6 : -27);
    void listWorkouts(db, from, to).then((w) => setList([...w].sort((a, b) => (b.startMs ?? 0) - (a.startMs ?? 0) || b.day.localeCompare(a.day))));
  }, [db, version, period]);
  const dots = (list ?? []).filter((w) => pace(w) !== null);
  const W = 320;
  const H = 180;
  const maxKm = Math.max(1, ...dots.map((w) => w.distanceM! / 1000)) * 1.1;
  const paces = dots.map((w) => pace(w)!);
  const pLo = Math.min(...paces, 99) * 0.95;
  const pHi = Math.max(...paces, 0) * 1.05;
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
        onChange={setPeriod}
      />
      {list === null ? (
        <p className="v-empty">Loading</p>
      ) : list.length === 0 ? (
        <p className="v-empty">No activities in this time.</p>
      ) : (
        <div className="v-cols v-cols-main">
          <div className="v-col">
            {dots.length > 0 && (
              <section className="v-section" aria-label="Pace and distance">
                <div className="v-muted v-small" style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Faster</span>
                  <span>Distance, km</span>
                </div>
                <Chart w={W} h={H} group label="Each dot is an activity">
                  <line x1="0" x2={W} y1={H - 1} y2={H - 1} stroke="var(--v-line)" />
                  {dots.map((w) => {
                    const x = (w.distanceM! / 1000 / maxKm) * (W - 16) + 8;
                    const y = pHi === pLo ? H / 2 : ((pace(w)! - pLo) / (pHi - pLo)) * (H - 20) + 10;
                    return (
                      <g
                        key={w.key}
                        role="button"
                        tabIndex={0}
                        aria-label={`${SPORT_LABEL[w.sport]}, ${fmtShort(w.day)}`}
                        onClick={() => setOpen(w)}
                        onKeyDown={(e) => e.key === "Enter" && setOpen(w)}
                        style={{ cursor: "pointer" }}
                      >
                        <circle cx={x} cy={y} r="14" fill="transparent" />
                        <circle cx={x} cy={y} r="6" fill={open?.key === w.key ? "var(--v-food)" : "var(--v-ink)"} />
                      </g>
                    );
                  })}
                </Chart>
              </section>
            )}
          </div>
          <ul className="v-list v-col">
            {list.map((w) => (
              <li key={w.key}>
                <button type="button" className="v-list-btn v-two" onClick={() => setOpen(w)}>
                  <span>
                    {SPORT_LABEL[w.sport]} <span className="v-muted v-small">{fmtShort(w.day)}</span>
                  </span>
                  <b>{w.distanceM ? `${(w.distanceM / 1000).toFixed(1)} km` : w.durationS ? fmtDur(w.durationS) : ""}</b>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {open && (
        <Sheet title={SPORT_LABEL[open.sport]} onClose={() => setOpen(null)}>
          <p className="v-muted" style={{ margin: "0 0 8px" }}>
            {fmtShort(open.day)}
            {open.startMs ? `, ${fmtTime(open.startMs)}` : ""}
          </p>
          <div className="v-tiles" style={{ paddingTop: 4 }}>
            {open.distanceM !== null && <Tile label="Distance" v={`${(open.distanceM / 1000).toFixed(2)} km`} />}
            {open.durationS !== null && <Tile label="Time" v={fmtDur(open.durationS)} />}
            {pace(open) !== null && <Tile label="Pace" v={fmtPace(pace(open)!)} />}
            {open.avgHr !== null && <Tile label="Heart rate" v={`${int(open.avgHr)} bpm`} />}
            {open.kcal !== null && <Tile label="Calories" v={`${int(open.kcal)} kcal`} />}
            {open.elevationM !== null && <Tile label="Climb" v={`${int(open.elevationM)} m`} />}
          </div>
        </Sheet>
      )}
    </>
  );
}

const Tile = ({ label, v }: { label: string; v: string }) => (
  <div className="v-tile">
    <span>{label}</span>
    <b>{v}</b>
  </div>
);

// ---- Weight ----

type WPeriod = "month" | "year";

function WeightView({ db, version, onChanged }: { db: SqlDriver; version: number; onChanged: () => void }) {
  const say = useSay();
  const [period, setPeriod] = useState<WPeriod>("month");
  const [list, setList] = useState<WeighIn[] | null>(null);
  const [editing, setEditing] = useState<WeighIn | "new" | null>(null);
  const [local, setLocal] = useState(0);
  const load = useCallback(() => {
    const to = today();
    const from = period === "month" ? addDays(to, -30) : addDays(to, -365);
    void listWeighIns(db, from, to).then(setList);
  }, [db, period]);
  useEffect(load, [load, version, local]);
  const changed = () => {
    setLocal((n) => n + 1);
    onChanged();
  };
  const pts = list ?? [];
  const W = 320;
  const H = 140;
  const lo = Math.min(...pts.map((p) => p.kg)) - 0.5;
  const hi = Math.max(...pts.map((p) => p.kg)) + 0.5;
  const t0 = pts[0]?.atMs ?? 0;
  const t1 = pts[pts.length - 1]?.atMs ?? 1;
  const x = (t: number) => (t1 === t0 ? W / 2 : ((t - t0) / (t1 - t0)) * (W - 12) + 6);
  const y = (kg: number) => H - ((kg - lo) / (hi - lo || 1)) * (H - 12) - 6;
  const latest = pts[pts.length - 1];
  return (
    <>
      <Seg
        label="Period"
        items={[
          { id: "month", label: "Month" },
          { id: "year", label: "Year" },
        ]}
        value={period}
        onChange={setPeriod}
      />
      <div className="v-cols v-cols-main">
        <section className="v-section v-col">
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
            <span>
              <span className="v-big">{latest ? latest.kg.toFixed(1) : "–"}</span> kg
            </span>
            <button type="button" className="v-btn v-small-btn" onClick={() => setEditing("new")}>
              Add
            </button>
          </div>
          {pts.length > 1 && (
            <Chart w={W} h={H} label={`Weight from ${pts[0].kg.toFixed(1)} to ${latest!.kg.toFixed(1)} kg`} style={{ marginTop: 10 }}>
              <path
                d={pts.map((p, i) => `${i ? "L" : "M"}${x(p.atMs).toFixed(1)},${y(p.kg).toFixed(1)}`).join(" ")}
                fill="none"
                stroke="var(--v-ink)"
                strokeWidth="2"
              />
              {pts.map((p) => (
                <circle key={p.key} cx={x(p.atMs)} cy={y(p.kg)} r="3" fill={p.corrected ? "var(--v-food)" : "var(--v-ink)"} />
              ))}
            </Chart>
          )}
        </section>
        <div className="v-col">
          {list === null ? (
            <p className="v-empty">Loading</p>
          ) : list.length === 0 ? (
            <p className="v-empty">No weigh-ins in this time.</p>
          ) : (
            <ul className="v-list">
              {[...list].reverse().map((w) => (
                <li key={w.key}>
                  <button type="button" className="v-list-btn v-two" onClick={() => setEditing(w)}>
                    <span>
                      {fmtDM(w.day)} <span className="v-muted v-small">{fmtTime(w.atMs)}</span>
                      {w.source === "synced" && <span className="v-muted v-small">{w.corrected ? " · changed" : " · scale"}</span>}
                    </span>
                    <b>{w.kg.toFixed(1)} kg</b>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {editing && (
        <WeighInSheet
          w={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (kg, atMs) => {
            const tz = timeZone();
            if (editing === "new") {
              const id = await addMeasurement(db, { kind: "weight", value: kg, unit: "kg", atMs, timeZone: tz });
              say("Saved", async () => {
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
}

const hhmm = (ms: number) => fmtTime(ms);

function WeighInSheet({
  w,
  onSave,
  onRemove,
  onClose,
}: {
  w: WeighIn | null;
  onSave: (kg: number, atMs: number) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const now = Date.now();
  const [kg, setKg] = useState(w ? w.kg.toFixed(1) : "");
  const [day, setDay] = useState(w?.day ?? today());
  const [time, setTime] = useState(hhmm(w?.atMs ?? now));
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const v = Number(kg.replace(",", "."));
  const ok = Number.isFinite(v) && v >= 20 && v <= 400;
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
    <Sheet title={w ? "Weigh-in" : "Add a weigh-in"} onClose={onClose}>
      <label className="v-field">
        Kilos
        <input inputMode="decimal" autoFocus value={kg} onChange={(e) => setKg(e.target.value)} />
      </label>
      <button type="button" className="v-row-btn" style={{ marginTop: 14 }} onClick={() => setPicking(true)}>
        <span className="v-grow">
          {fmtShort(day)}, {time}
        </span>
        <span className="v-chev">{Svg.chev}</span>
      </button>
      {error && (
        <p role="alert" style={{ color: "var(--v-danger)" }}>
          {error}
        </p>
      )}
      <div className="v-btns">
        {onRemove && (
          <button type="button" className="v-btn-2 v-danger" onClick={onRemove}>
            Remove
          </button>
        )}
        <button
          type="button"
          className="v-btn"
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
      </div>
    </Sheet>
  );
}
