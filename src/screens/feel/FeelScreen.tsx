import { useEffect, useRef, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import { listDayNotes, saveDayNote, SCALE, type DayNote } from "../../domain/journal/entries";
import { today } from "../../ui/common";
import { Title, fmtMonth, fmtShort, monthCells, Sheet, Svg, useSay } from "../../ui/kit";
import { useWide } from "../../ui/wide";

/**
 * How I feel (2.0), from Settings: one month at a time, each day with its mood and energy. A tap on
 * a day changes them. There is no note field any more, but a note written before is kept as it is
 * (saveDayNote is given the old body back).
 */

const addMonth = (month: string, n: number) => {
  const d = new Date(`${month}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const lastDay = (month: string) => monthCells(month).filter(Boolean).pop()!;

export function FeelScreen({ db, version, onBack, onChanged }: { db: SqlDriver; version: number; onBack: () => void; onChanged: () => void }) {
  const say = useSay();
  const now = today();
  const [month, setMonth] = useState(now.slice(0, 7));
  const [notes, setNotes] = useState<Map<string, DayNote>>(new Map());
  const [open, setOpen] = useState<string | null>(null);
  const [local, setLocal] = useState(0);
  const page = useRef<HTMLDivElement>(null);
  // A computer shows the month before beside this one: good and bad weeks read across the turn of a month.
  const wide = useWide(page);
  const months = wide ? [addMonth(month, -1), month] : [month];
  const first = months[0];
  useEffect(() => {
    void listDayNotes(db, `${first}-01`, lastDay(month)).then((ns) => setNotes(new Map(ns.map((n) => [n.day, n]))));
  }, [db, first, month, version, local]);
  const save = async (day: string, mood: number | null, energy: number | null) => {
    const before = notes.get(day) ?? null;
    await saveDayNote(db, { day, mood, energy, body: before?.body ?? "" }, now);
    setLocal((n) => n + 1);
    onChanged();
    say("Saved", async () => {
      await saveDayNote(db, { day, mood: before?.mood ?? null, energy: before?.energy ?? null, body: before?.body ?? "" }, now);
      setLocal((n) => n + 1);
      onChanged();
    });
  };
  const sel = open ? (notes.get(open) ?? null) : null;
  return (
    <div className="v-page v-wide" ref={page}>
      <div className="v-head">
        <button type="button" className="v-icon-btn" aria-label="Back to Settings" onClick={onBack} style={{ marginLeft: -10 }}>
          {Svg.back}
        </button>
        <Title>How I feel</Title>
      </div>
      <div className="v-cal-head">
        <button type="button" className="v-icon-btn" aria-label="Previous month" onClick={() => setMonth(addMonth(month, -1))}>
          {Svg.back}
        </button>
        <span>{wide ? `${fmtMonth(first)} – ${fmtMonth(month)}` : fmtMonth(month)}</span>
        <button type="button" className="v-icon-btn" aria-label="Next month" disabled={month >= now.slice(0, 7)} onClick={() => setMonth(addMonth(month, 1))}>
          {Svg.next}
        </button>
      </div>
      <div className="v-cols">
        {months.map((m) => (
          <div key={m} className="v-col">
            {wide && <h2 className="v-h2">{fmtMonth(m)}</h2>}
            <div className="v-cal" style={{ gap: 4 }}>
              {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                <span key={i} aria-hidden>
                  {d}
                </span>
              ))}
              {monthCells(m).map((d, i) => {
                if (!d) return <span key={`p${i}`} />;
                const n = notes.get(d);
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={d > now}
                    aria-label={`${fmtShort(d)}${n?.mood ? `, mood ${n.mood}` : ""}${n?.energy ? `, energy ${n.energy}` : ""}`}
                    onClick={() => setOpen(d)}
                    style={{ height: 60, display: "grid", alignContent: "center", gap: 2, background: n ? "var(--v-soft)" : undefined }}
                  >
                    <span style={{ fontSize: 12, color: "var(--v-muted)", padding: 0 }}>{Number(d.slice(8))}</span>
                    <b style={{ fontSize: 14 }}>{n?.mood ?? "·"}</b>
                    <span style={{ fontSize: 12, padding: 0 }}>{n?.energy ?? ""}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <p className="v-muted v-small">Each day: mood on top, energy under it, 1 to 5.</p>
      {open && (
        <Sheet title={fmtShort(open)} onClose={() => setOpen(null)}>
          {(["Mood", "Energy"] as const).map((name) => {
            const v = name === "Mood" ? sel?.mood : sel?.energy;
            return (
              <div key={name} className="v-rate" role="group" aria-label={name}>
                <span>{name}</span>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={v === n}
                    aria-label={`${name} ${n}, ${SCALE[n - 1]}`}
                    onClick={() => void save(open, name === "Mood" ? n : (sel?.mood ?? null), name === "Energy" ? n : (sel?.energy ?? null))}
                  >
                    {n}
                  </button>
                ))}
              </div>
            );
          })}
        </Sheet>
      )}
    </div>
  );
}
