import { useEffect, useRef, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import { listDayNotes, saveDayNote, SCALE, type DayNote } from "../../domain/journal/entries";
import { listDrinks } from "../../domain/alcohol/alcohol";
import { metricDays } from "../../domain/metrics/queries";
import { addDays } from "../../core/tz";
import { today } from "../../ui/common";
import { Seg, Title, fmtMonth, fmtShort, fmtWeekday, monthCells, Sheet, Svg, useSay } from "../../ui/kit";
import { useDesk, useWide } from "../../ui/wide";
import { DeskBars, DeskCard } from "../../ui/desk";

const addMonth = (month: string, n: number) => {
  const d = new Date(`${month}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const lastDay = (month: string) => monthCells(month).filter(Boolean).pop()!;

/** Energy 1 to 5 as the canvas's five blues, light to dark. */
const ENERGY_BG = ["var(--v-feel-1)", "var(--v-feel-2)", "var(--v-feel-3)", "var(--v-feel-4)", "var(--v-feel-5)"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hm = (s: number) => `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`;

/**
 * How I feel (canvas G01 to G04), from Settings: a month at a time, each day coloured by its energy
 * (darker, more), an orange dot when there were drinks the day before, today ringed. Under it the
 * day picked (Today at first): Mood and Energy to fill in, saved as soon as both are in; a day
 * filled in shows them with Change and what came before. Then energy after no drinks against after
 * drinks. The month opens "Choose a month or year". A note written before 2.0 is kept as it is.
 */
/** embedded: a tab of Activities and weight (the owner's ask, 29 Dec 2026), under that page's own header. */
export function FeelScreen({
  db,
  version,
  onBack,
  onChanged,
  embedded = false,
}: {
  db: SqlDriver;
  version: number;
  onBack?: () => void;
  onChanged: () => void;
  embedded?: boolean;
}) {
  const say = useSay();
  const now = today();
  const [month, setMonth] = useState(now.slice(0, 7));
  const [notes, setNotes] = useState<Map<string, DayNote>>(new Map());
  const [drinks, setDrinks] = useState<Map<string, number>>(new Map());
  const [sleep, setSleep] = useState<Map<string, number>>(new Map());
  const [year, setYear] = useState<DayNote[]>([]);
  const [yearDrinks, setYearDrinks] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState(now);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<{ mood: number | null; energy: number | null }>({ mood: null, energy: null });
  const [choosing, setChoosing] = useState(false);
  const [local, setLocal] = useState(0);
  const page = useRef<HTMLDivElement>(null);
  const wide = useWide(page);
  const desk = useDesk(page);
  // On a computer the year opens first (How I feel C); Month is the calendar the phone shows.
  const [deskView, setDeskView] = useState<"month" | "year">("year");
  const from = addDays(`${month}-01`, -1);
  useEffect(() => {
    void listDayNotes(db, `${month}-01`, lastDay(month)).then((ns) => setNotes(new Map(ns.map((n) => [n.day, n]))));
    void listDrinks(db, from, lastDay(month)).then((ds) => {
      const m = new Map<string, number>();
      for (const d of ds) m.set(d.localDay, (m.get(d.localDay) ?? 0) + 1);
      setDrinks(m);
    });
    void metricDays(db, "sleep_durationInSeconds", `${month}-01`, lastDay(month)).then((r) => setSleep(r.values));
  }, [db, month, from, version, local]);
  useEffect(() => {
    // The comparison and the month picker look at the last year of check-ins.
    const y0 = addDays(now, -365);
    void listDayNotes(db, y0, now).then(setYear);
    void listDrinks(db, addDays(y0, -1), now).then((ds) => setYearDrinks(new Set(ds.map((d) => d.localDay))));
  }, [db, now, version, local]);

  const save = async (day: string, mood: number, energy: number) => {
    const before = notes.get(day) ?? null;
    await saveDayNote(db, { day, mood, energy, body: before?.body ?? "" }, now);
    setEditing(false);
    setLocal((n) => n + 1);
    onChanged();
    say("Saved", async () => {
      await saveDayNote(db, { day, mood: before?.mood ?? null, energy: before?.energy ?? null, body: before?.body ?? "" }, now);
      setLocal((n) => n + 1);
      onChanged();
    });
  };
  const pick = (d: string) => {
    setPicked(d);
    setEditing(false);
    setDraft({ mood: null, energy: null });
  };
  const sel = notes.get(picked) ?? null;
  const filled = sel?.mood != null && sel?.energy != null;
  const rate = (name: "Mood" | "Energy", v: number | null) => (
    <div className="v-rate" role="group" aria-label={name}>
      <span>{name}</span>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={v === n}
          aria-label={`${name} ${n}, ${SCALE[n - 1]}`}
          onClick={() => {
            const next = name === "Mood" ? { ...draft, mood: n } : { ...draft, energy: n };
            setDraft(next);
            if (next.mood !== null && next.energy !== null) void save(picked, next.mood, next.energy);
          }}
        >
          {n}
        </button>
      ))}
    </div>
  );
  const avg = (ns: DayNote[]) => (ns.length ? ns.reduce((a, n) => a + n.energy!, 0) / ns.length : null);
  const withE = year.filter((n) => n.energy != null);
  const after = avg(withE.filter((n) => yearDrinks.has(addDays(n.day, -1))));
  const noAfter = avg(withE.filter((n) => !yearDrinks.has(addDays(n.day, -1))));
  const dayLabel = (d: string) => (d === now ? "Today" : `${fmtWeekday(d)} ${Number(d.slice(8))} ${fmtMonth(d.slice(0, 7)).split(" ")[0].slice(0, 3)}`);
  const before = drinks.get(addDays(picked, -1)) ?? 0;
  const slept = sleep.get(picked);

  const calendar = (
    <section aria-label={fmtMonth(month)}>
      <div className="v-datebar">
        <button type="button" className="v-icon-btn" aria-label="Previous month" onClick={() => setMonth(addMonth(month, -1))}>
          {Svg.back}
        </button>
        <button type="button" className="v-date" aria-label={`${fmtMonth(month)}, choose a month`} onClick={() => setChoosing(true)}>
          {Svg.cal}
          {fmtMonth(month)}
        </button>
        <button type="button" className="v-icon-btn" aria-label="Next month" disabled={month >= now.slice(0, 7)} onClick={() => setMonth(addMonth(month, 1))}>
          {Svg.next}
        </button>
      </div>
      <div className="v-feel-cal">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <span key={i} aria-hidden className="v-muted">
            {d}
          </span>
        ))}
        {monthCells(month).map((d, i) => {
          if (!d) return <span key={`p${i}`} />;
          const n = notes.get(d);
          const e = n?.energy ?? null;
          const dot = (drinks.get(addDays(d, -1)) ?? 0) > 0;
          return (
            <button
              key={d}
              type="button"
              disabled={d > now}
              className={`${d === now ? "v-today" : ""}${d === picked && d !== now ? " v-picked" : ""}`}
              aria-pressed={d === picked}
              aria-label={`${fmtShort(d)}${n?.mood ? `, mood ${n.mood}` : ""}${e ? `, energy ${e}` : ""}${dot ? ", drinks the day before" : ""}`}
              onClick={() => pick(d)}
              style={e ? { background: ENERGY_BG[e - 1], color: e >= 2 ? "var(--v-on-color)" : "var(--v-ink)" } : undefined}
            >
              {Number(d.slice(8))}
              {dot && <i className="v-feel-dot" />}
            </button>
          );
        })}
      </div>
      <div className="v-feel-legend v-muted">
        <span>
          Low
          {ENERGY_BG.map((b) => (
            <i key={b} style={{ background: b }} />
          ))}
          High
        </span>
        <span>
          <i className="v-feel-dot" style={{ position: "static" }} /> Drinks the day before
        </span>
      </div>
    </section>
  );

  const day = (
    <section aria-label={dayLabel(picked)} className="v-feel-day">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <h2 className="v-h2" style={{ margin: 0 }}>
          {dayLabel(picked)}
        </h2>
        {(!filled || editing) && <span className="v-muted v-small">{filled ? "Change it" : "No check-in yet"}</span>}
      </div>
      {filled && !editing ? (
        <>
          <div className="v-feel-shown">
            <div>
              <span className="v-muted v-small">Mood</span>
              <span>
                <b>{sel!.mood}</b> of 5
              </span>
            </div>
            <div>
              <span className="v-muted v-small">Energy</span>
              <span>
                <b>{sel!.energy}</b> of 5
              </span>
            </div>
            <button type="button" className="v-btn-2" onClick={() => (setEditing(true), setDraft({ mood: sel!.mood, energy: sel!.energy }))}>
              Change
            </button>
          </div>
          {(before > 0 || slept !== undefined) && (
            <p className="v-muted v-small" style={{ margin: "6px 0 0" }}>
              {[before > 0 && `${before} ${before === 1 ? "drink" : "drinks"} the day before`, slept !== undefined && `slept ${hm(slept)}`]
                .filter(Boolean)
                .join(", ")
                .replace(/^s/, "S")}
            </p>
          )}
        </>
      ) : (
        <div style={{ marginTop: 8 }}>
          {rate("Mood", draft.mood)}
          {rate("Energy", draft.energy)}
        </div>
      )}
    </section>
  );

  const compare = after !== null && noAfter !== null && (
    <section aria-label="Energy and drinks" className="v-feel-compare">
      <h2 className="v-h2">Energy</h2>
      {(
        [
          ["After no drinks", noAfter],
          ["After drinks", after],
        ] as const
      ).map(([l, v]) => (
        <div key={l} className="v-feel-bar">
          <span>{l}</span>
          <span className="v-feel-track">
            <span style={{ width: `${(v / 5) * 100}%` }} />
          </span>
          <b>{v.toFixed(1)}</b>
        </div>
      ))}
    </section>
  );

  // On a computer (web canvas, How I feel C): every day of the year at a glance, mood and energy by
  // month, and the day picked (today at first) to fill in.
  const y = now.slice(0, 4);
  const byDay = new Map(year.map((n) => [n.day, n]));
  const jan1 = `${y}-01-01`;
  const lead = (new Date(`${jan1}T12:00:00Z`).getUTCDay() + 6) % 7;
  const daysSoFar = Math.round((Date.parse(`${now}T12:00:00Z`) - Date.parse(`${jan1}T12:00:00Z`)) / 86_400_000) + 1;
  const monthAvg = (k: "mood" | "energy") =>
    MONTHS.map((_, i) => {
      const ns = year.filter((n) => n.day.startsWith(`${y}-${String(i + 1).padStart(2, "0")}`) && n[k] != null);
      return ns.length ? ns.reduce((a, n) => a + n[k]!, 0) / ns.length : null;
    });
  const letters = MONTHS.map((m) => m[0]);
  const yearDesk = (
    <div className="v-desk">
      <DeskCard title={`Every day of ${y}`} note="darker: more energy · dot: drinks the day before">
        <div className="v-desk-heat" style={{ gridTemplateColumns: `repeat(${Math.ceil((lead + daysSoFar) / 7)}, minmax(0, 1fr))` }}>
          {Array.from({ length: lead }, (_, i) => (
            <span key={`p${i}`} />
          ))}
          {Array.from({ length: daysSoFar }, (_, i) => {
            const d = addDays(jan1, i);
            const e = byDay.get(d)?.energy ?? null;
            const dot = yearDrinks.has(addDays(d, -1));
            return (
              <button
                key={d}
                type="button"
                aria-pressed={d === picked}
                aria-label={`${fmtShort(d)}${e ? `, energy ${e}` : ", no check-in"}${dot ? ", drinks the day before" : ""}`}
                className={d === now ? "v-today" : undefined}
                style={e ? { background: ENERGY_BG[e - 1] } : undefined}
                onClick={() => pick(d)}
              >
                {dot && <i className="v-feel-dot" />}
              </button>
            );
          })}
        </div>
      </DeskCard>
      <div className="v-desk-row3">
        <DeskCard title="Mood" note="a day, each month">
          <DeskBars values={monthAvg("mood")} labels={letters} label="Average mood each month" color="var(--v-meal-prep)" height={130} />
        </DeskCard>
        <DeskCard title="Energy" note="a day, each month">
          <DeskBars values={monthAvg("energy")} labels={letters} label="Average energy each month" height={130} />
        </DeskCard>
        <div className="v-desk-card">
          {day}
          {compare}
        </div>
      </div>
    </div>
  );

  return (
    <div className={embedded ? undefined : "v-page v-wide"} ref={page}>
      {!embedded && (
        <div className="v-head">
          <button type="button" className="v-icon-btn narrow-only" aria-label="Back" onClick={onBack} style={{ marginLeft: -10 }}>
            {Svg.back}
          </button>
          <Title>How I feel</Title>
        </div>
      )}
      {desk && (
        <Seg
          label="Show"
          items={[
            { id: "month", label: "Month" },
            { id: "year", label: "Year" },
          ]}
          value={deskView}
          onChange={setDeskView}
        />
      )}
      {desk && deskView === "year" ? (
        yearDesk
      ) : wide ? (
        <div className="v-cols">
          <div className="v-col">{calendar}</div>
          <div className="v-col">
            {day}
            {compare}
          </div>
        </div>
      ) : (
        <>
          {calendar}
          {day}
          {compare}
        </>
      )}
      {choosing && (
        <MonthPicker
          now={now}
          month={month}
          counts={year}
          onPick={(m) => (setMonth(m), setChoosing(false))}
          onToday={() => (setMonth(now.slice(0, 7)), pick(now), setChoosing(false))}
          onClose={() => setChoosing(false)}
        />
      )}
    </div>
  );
}

/** "Choose a month or year": the months of a year with their check-ins (canvas G02). */
function MonthPicker({
  now,
  month,
  counts,
  onPick,
  onToday,
  onClose,
}: {
  now: string;
  month: string;
  counts: DayNote[];
  onPick: (m: string) => void;
  onToday: () => void;
  onClose: () => void;
}) {
  const [y, setY] = useState(Number(month.slice(0, 4)));
  const n = (m: string) => counts.filter((c) => c.day.startsWith(m) && (c.mood != null || c.energy != null)).length;
  return (
    <Sheet title="Choose a month or year" onClose={onClose}>
      <div className="v-datebar">
        <button type="button" className="v-icon-btn" aria-label="Previous year" onClick={() => setY(y - 1)}>
          {Svg.back}
        </button>
        <b>{y}</b>
        <button type="button" className="v-icon-btn" aria-label="Next year" disabled={y >= Number(now.slice(0, 4))} onClick={() => setY(y + 1)}>
          {Svg.next}
        </button>
      </div>
      <div className="v-month-grid">
        {MONTHS.map((name, i) => {
          const m = `${y}-${String(i + 1).padStart(2, "0")}`;
          const c = n(m);
          return (
            <button key={m} type="button" disabled={m > now.slice(0, 7)} aria-pressed={m === month} onClick={() => onPick(m)}>
              {name}
              {c > 0 && <span>{c} check-ins</span>}
            </button>
          );
        })}
      </div>
      <div className="v-btns" style={{ marginTop: 12 }}>
        <button type="button" className="v-btn-2" onClick={() => onPick(`${y}-01`)}>
          All of {y}
        </button>
        <button type="button" className="v-btn-2" onClick={onToday}>
          Today
        </button>
      </div>
    </Sheet>
  );
}
