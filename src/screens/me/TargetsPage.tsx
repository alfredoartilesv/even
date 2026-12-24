import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SqlDriver } from "../../db/driver";
import { loadTargets, setTarget, type DailyTargets, type TargetKey } from "../../domain/me/targets";
import { failed, MsgLine, today, type Msg } from "../../ui/common";
import { int, Sheet, useSay } from "../../ui/kit";
import { useDesk } from "../../ui/wide";
import { HowYouDid } from "./TargetsDesk";

const ROWS: { key: TargetKey; label: string; note: string; step: number; start: number; min: number; max: number; unit: string }[] = [
  { key: "kcal", label: "Calories", note: "per day, at most", step: 50, start: 2300, min: 1000, max: 6000, unit: "kcal" },
  { key: "protein", label: "Protein", note: "per day", step: 5, start: 120, min: 20, max: 400, unit: "g" },
  { key: "carbs", label: "Carbs", note: "per day", step: 5, start: 240, min: 20, max: 800, unit: "g" },
  { key: "fat", label: "Fat", note: "per day", step: 5, start: 70, min: 10, max: 300, unit: "g" },
  { key: "steps", label: "Steps", note: "per day", step: 500, start: 10000, min: 1000, max: 50000, unit: "" },
  { key: "drinks", label: "Drinks", note: "per week, at most", step: 1, start: 10, min: 0, max: 50, unit: "drinks" },
];

/**
 * Settings > Targets (canvas O11, O12): the macro split as a bar, and what the macros add up to
 * against the calories; then the goals, each with − and + (saved a moment after the last tap). Edit,
 * or a tap on a number, turns the numbers into fields with Remove; Done goes back. Choose goals adds
 * one not set yet, and holds the other goals.
 */
export function TargetsPage({ db, version, goals, onChanged }: { db: SqlDriver; version: number; goals: ReactNode; onChanged: () => void; ask?: () => void }) {
  const say = useSay();
  const [t, setT] = useState<DailyTargets | null>(null);
  const [editing, setEditing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // Always rendered, so the computer layout can measure it before the targets load.
  const box = useRef<HTMLDivElement>(null);
  // The page sits beside the settings list, so it is narrower than a whole page: 40rem is enough for two columns.
  const desk = useDesk(box, 640);

  useEffect(() => {
    void loadTargets(db, today()).then(setT);
  }, [db, version]);

  // Saved a moment after the last tap, so stepping 2,300 to 2,000 writes one target, not six.
  const change = (key: TargetKey, value: number | null, wait = 700) => {
    setT((cur) => (cur ? { ...cur, [key]: value } : cur));
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(() => {
      void setTarget(db, key, value, today()).then(
        () => onChanged(),
        (err) => setMsg(failed(err, "me.targets")),
      );
    }, wait);
  };

  if (!t) return <div ref={box} />;
  const p = (t.protein ?? 0) * 4;
  const c = (t.carbs ?? 0) * 4;
  const f = (t.fat ?? 0) * 9;
  const sum = p + c + f;
  const pct = (n: number) => Math.round((n / (sum || 1)) * 100);
  const set = ROWS.filter((r) => t[r.key] !== null);
  const unset = ROWS.filter((r) => t[r.key] === null);
  const note = (r: (typeof ROWS)[number]) => r.note.replace("per day", "a day").replace("per week", "a week");
  const page = (
    <div className="v-targets">
      {sum > 0 && (
        <section aria-label="Your macros">
          <div className="v-split-bar" aria-hidden>
            <span style={{ flex: p, background: "var(--v-blue)" }} />
            <span style={{ flex: c, background: "var(--v-food)" }} />
            <span style={{ flex: f, background: "var(--v-ink)" }} />
            {t.kcal !== null && sum < t.kcal && <span style={{ flex: t.kcal - sum, background: "var(--v-track)" }} />}
          </div>
          <div className="v-legend" style={{ margin: "8px 0 6px" }}>
            <span>
              <i className="v-key" style={{ background: "var(--v-blue)" }} />
              Protein {pct(p)}%
            </span>
            <span>
              <i className="v-key" style={{ background: "var(--v-food)" }} />
              Carbs {pct(c)}%
            </span>
            <span>
              <i className="v-key" style={{ background: "var(--v-ink)" }} />
              Fat {pct(f)}%
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 500 }}>
            Your macros add up to {int(sum)}
            {t.kcal === null || Math.abs(sum - t.kcal) < 1 ? "." : `, ${int(Math.abs(sum - t.kcal))} ${sum > t.kcal ? "over" : "under"} your calories.`}
          </p>
        </section>
      )}
      <div className="v-targets-head">
        <span className="v-muted">Your goals</span>
        <button type="button" className="v-link" style={{ fontWeight: 600 }} onClick={() => setEditing(!editing)}>
          {editing ? "Done" : "Edit"}
        </button>
      </div>
      <ul className="v-list">
        {set.map((r) => {
          const v = t[r.key]!;
          return (
            <li key={r.key} className="v-target-row">
              <span>
                {r.label}
                <span className="v-muted" style={{ display: "block", fontSize: 12 }}>
                  {note(r)}
                </span>
              </span>
              {editing ? (
                <span className="v-target-edit">
                  <input
                    className="v-input"
                    inputMode="numeric"
                    aria-label={r.label}
                    defaultValue={String(v)}
                    onChange={(e) => {
                      const n = Number(e.target.value.replace(/[^\d.]/g, ""));
                      if (Number.isFinite(n) && n >= r.min && n <= r.max) change(r.key, n);
                    }}
                  />
                  <span className="v-muted v-small">{r.unit === "g" ? "g" : ""}</span>
                  <button
                    type="button"
                    className="v-link"
                    style={{ fontWeight: 600 }}
                    onClick={() => {
                      change(r.key, null, 0);
                      say(`${r.label} removed`, () => change(r.key, v, 0));
                    }}
                  >
                    Remove
                  </button>
                </span>
              ) : (
                <span className="v-target-step">
                  <button type="button" className="v-btn-2" aria-label={`${r.label}, less`} onClick={() => change(r.key, Math.max(r.min, v - r.step))}>
                    −
                  </button>
                  <button type="button" className="v-target-val" aria-label={`${r.label}, type it`} onClick={() => setEditing(true)}>
                    {v.toLocaleString("en-GB")}
                    {r.unit === "g" ? " g" : ""}
                  </button>
                  <button type="button" className="v-btn-2" aria-label={`${r.label}, more`} onClick={() => change(r.key, Math.min(r.max, v + r.step))}>
                    +
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <MsgLine msg={msg} />
      <button type="button" className="v-btn-2 v-wide" style={{ marginTop: 16 }} onClick={() => setChoosing(true)}>
        Choose goals
      </button>
      {choosing && (
        <Sheet title="Choose goals" onClose={() => setChoosing(false)}>
          {unset.length > 0 && (
            <ul className="v-list">
              {unset.map((r) => (
                <li key={r.key} className="v-target-row">
                  <span>
                    {r.label}
                    <span className="v-muted" style={{ display: "block", fontSize: 12 }}>
                      {note(r)}
                    </span>
                  </span>
                  <button type="button" className="v-btn-2" onClick={() => (change(r.key, r.start, 0), say(`${r.label} added`))}>
                    Add
                  </button>
                </li>
              ))}
            </ul>
          )}
          <h3 className="v-h2" style={{ margin: "14px 0 6px" }}>
            Other goals
          </h3>
          {goals}
        </Sheet>
      )}
    </div>
  );
  // On a computer (web canvas, You A): how the last 4 weeks went against these goals, beside them.
  return (
    <div ref={box} className={desk ? "v-desk-targets" : undefined}>
      {page}
      {desk && <HowYouDid db={db} version={version} targets={t} />}
    </div>
  );
}
