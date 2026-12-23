import { useEffect, useState, type RefObject } from "react";

/** The content width (52rem at 16px) from which a v-wide page lays out in two columns; v2.css says the same. */
export const WIDE_PX = 832;

/**
 * Whether a v-wide page is wide enough for its columns, from the page's own width (the room beside
 * the menu, not the window). For what CSS alone cannot do: render a panel only where it is seen.
 */
export function useWide(ref: RefObject<HTMLElement | null>): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= WIDE_PX));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return wide;
}
