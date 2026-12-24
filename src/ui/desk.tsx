import { useState, type ReactNode } from "react";
import { Scrub } from "./scrub";

/**
 * Small charts for the computer layouts (web canvas, 24 Dec 2026): a card with a title and a note,
 * bars or a line over a few days, weeks or months. The shapes stretch to the card; the labels are
 * text under them, so they never stretch.
 */

export function DeskCard({ title, note, children, className }: { title: ReactNode; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`v-desk-card${className ? ` ${className}` : ""}`} aria-label={typeof title === "string" ? title : undefined}>
      <div className="v-desk-card-head">
        <b>{title}</b>
        {note !== undefined && <span className="v-muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

const VW = 300;

function Labels({ labels }: { labels: string[] }) {
  return (
    <div className="v-desk-labels" aria-hidden>
      {labels.map((l, i) => (
        <span key={i}>{l}</span>
      ))}
    </div>
  );
}

/** One bar per value; a dashed line at the target; the picked bar full, the others lighter. */
export function DeskBars({
  values,
  labels,
  label,
  color = "var(--v-blue)",
  colors,
  target = null,
  pick = null,
  height = 120,
}: {
  values: (number | null)[];
  labels: string[];
  label: string;
  color?: string;
  colors?: string[];
  target?: number | null;
  pick?: number | null;
  height?: number;
}) {
  const top = Math.max(1, target ?? 0, ...values.map((v) => v ?? 0)) * 1.1;
  const slot = VW / Math.max(1, values.length);
  const y = (v: number) => height - (v / top) * height;
  return (
    <div className="v-desk-chart" role="img" aria-label={label}>
      <svg viewBox={`0 0 ${VW} ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden>
        {values.map((v, i) =>
          v === null ? null : (
            <rect
              key={i}
              x={i * slot + slot * 0.15}
              y={y(v)}
              width={slot * 0.7}
              height={Math.max(1, height - y(v))}
              rx="3"
              fill={colors?.[i] ?? color}
              fillOpacity={pick === null || pick === i ? 1 : 0.45}
            />
          ),
        )}
        {target !== null && <line x1="0" x2={VW} y1={y(target)} y2={y(target)} stroke="var(--v-ink)" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />}
      </svg>
      <Labels labels={labels} />
    </div>
  );
}

/**
 * A line through the values (gaps stay gaps), with an optional target and a light fill under it.
 * A finger slid along it (or a mouse pointed at it) picks a point and shows its value.
 */
export function DeskLine({
  values,
  labels,
  label,
  color = "var(--v-ink)",
  target = null,
  fill = false,
  height = 120,
  names,
  fmt = (v) => String(Math.round(v)),
}: {
  values: (number | null)[];
  labels: string[];
  label: string;
  color?: string;
  target?: number | null;
  fill?: boolean;
  height?: number;
  /** What each point is called when picked (a day, a month); the labels under it when not given. */
  names?: string[];
  fmt?: (v: number) => string;
}) {
  const [pick, setPick] = useState<number | null>(null);
  const xs = values.filter((v): v is number => v !== null);
  if (xs.length === 0) return <p className="v-muted v-small">Nothing yet.</p>;
  let lo = Math.min(...xs, target ?? Infinity);
  let hi = Math.max(...xs, target ?? -Infinity);
  const pad = (hi - lo) * 0.15 || 1;
  lo -= pad;
  hi += pad;
  const n = values.length;
  const x = (i: number) => (n === 1 ? VW / 2 : (i * VW) / (n - 1));
  const y = (v: number) => height - ((v - lo) / (hi - lo)) * height;
  const pts = values.map((v, i) => (v === null ? null : ([x(i), y(v)] as const)));
  const d = pts.reduce((s, p, i) => (p ? `${s}${s && pts[i - 1] ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}` : s), "");
  const firstI = pts.findIndex((p) => p);
  const lastI = pts.length - 1 - [...pts].reverse().findIndex((p) => p);
  // The point picked, or the nearest one with a value when the finger is on a gap.
  const near =
    pick === null
      ? null
      : (values
          .map((v, i) => (v === null ? null : i))
          .filter((i): i is number => i !== null)
          .sort((a, b) => Math.abs(a - pick) - Math.abs(b - pick))[0] ?? null);
  const name = (i: number) => names?.[i] ?? labels[i] ?? "";
  const tip = near === null ? null : `${name(near)}: ${fmt(values[near]!)}`;
  return (
    <div className="v-desk-chart v-scrub-wrap" role="group" aria-label={label}>
      <svg viewBox={`0 0 ${VW} ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden>
        {fill && <path d={`${d}L${x(lastI)},${height}L${x(firstI)},${height}Z`} fill={color} fillOpacity="0.12" />}
        {target !== null && <line x1="0" x2={VW} y1={y(target)} y2={y(target)} stroke="var(--v-ink)" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />}
        <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {near !== null && <line x1={x(near)} x2={x(near)} y1="0" y2={height} stroke="var(--v-ink)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
      {near !== null && (
        <>
          <i className="v-scrub-dot" style={{ left: `${(x(near) / VW) * 100}%`, top: y(values[near]!), background: color }} />
          <span className="v-scrub-tip" style={{ left: `${Math.min(85, Math.max(15, (x(near) / VW) * 100))}%` }}>
            {tip}
          </span>
        </>
      )}
      <Scrub steps={n} value={pick} onChange={setPick} label={`${label}: pick a point`} text={tip ?? undefined} />
      <Labels labels={labels} />
    </div>
  );
}

/** A thin bar split into parts, for where the calories came from. */
export function DeskSplit({ parts, label }: { parts: { v: number; color: string }[]; label: string }) {
  const t = parts.reduce((s, p) => s + p.v, 0) || 1;
  return (
    <div className="v-desk-split" role="img" aria-label={label}>
      {parts.map((p, i) => (p.v > 0 ? <span key={i} style={{ width: `${(p.v / t) * 100}%`, background: p.color }} /> : null))}
    </div>
  );
}

/** A small ring of what was eaten against the target, darker past it (7 days A's day cards). */
export function MiniRing({ eaten, target, size = 88 }: { eaten: number; target: number | null; size?: number }) {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  const over = target !== null && eaten > target;
  const f = target ? Math.min(1, eaten / target) : eaten > 0 ? 1 : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <g transform={`rotate(-90 ${size / 2} ${size / 2})`} fill="none" strokeWidth="9">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--v-track)" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={over ? "var(--v-over)" : "var(--v-food)"} strokeDasharray={`${f * c} ${c}`} strokeLinecap="round" />
      </g>
    </svg>
  );
}
