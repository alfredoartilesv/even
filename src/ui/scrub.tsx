import type { PointerEvent } from "react";

/**
 * Slide a finger along a chart to pick a point (story S04: "Slide a finger along the chart").
 * A see-through range input laid over the chart: a finger drags it, a tap jumps to that spot, the
 * arrow keys step it, and a screen reader reads it as a slider. A mouse picks by pointing alone.
 */
export function Scrub({
  steps,
  value,
  onChange,
  label,
  text,
}: {
  /** How many points there are to pick, 0 to steps - 1. */
  steps: number;
  value: number | null;
  onChange: (i: number | null) => void;
  label: string;
  /** What the point picked says, for a screen reader. */
  text?: string;
}) {
  const at = (e: PointerEvent<HTMLInputElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1)));
    return Math.round(f * (steps - 1));
  };
  return (
    <input
      type="range"
      className="v-scrub"
      min={0}
      max={Math.max(0, steps - 1)}
      step={1}
      value={value ?? steps - 1}
      aria-label={label}
      aria-valuetext={text}
      onChange={(e) => onChange(Number(e.target.value))}
      onPointerMove={(e) => e.pointerType === "mouse" && onChange(at(e))}
      onPointerLeave={(e) => e.pointerType === "mouse" && onChange(null)}
    />
  );
}
