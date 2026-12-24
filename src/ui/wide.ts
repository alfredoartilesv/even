import { useEffect, useState, type RefObject } from "react";

/** The content width (52rem at 16px) from which a v-wide page lays out in two columns; v2.css says the same. */
export const WIDE_PX = 832;

/**
 * Whether a v-wide page is wide enough for its columns, from the page's own width (the room beside
 * the menu, not the window). For what CSS alone cannot do: render a panel only where it is seen.
 */
export function useWide(ref: RefObject<HTMLElement | null>, minPx = WIDE_PX): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= minPx));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, minPx]);
  return wide;
}

/** The window width (64rem) from which the web app shows its side menu; web.css says the same. */
const DESK_MQ = "(min-width: 64rem)";

/**
 * Whether a page lays out for a computer: wide enough for its columns, inside the web app's frame,
 * in a window as wide as the side menu needs. The phone app has no frame, so it keeps its own
 * layout on any screen (the owner's call, 24 Dec 2026: the desk layouts must not change the app).
 * A panel beside a list (Settings) passes a smaller width of its own.
 */
export function useDesk(ref: RefObject<HTMLElement | null>, minPx = WIDE_PX): boolean {
  const wide = useWide(ref, minPx);
  const [inFrame, setInFrame] = useState(false);
  const [big, setBig] = useState(() => typeof matchMedia !== "undefined" && matchMedia(DESK_MQ).matches);
  useEffect(() => {
    setInFrame(!!ref.current?.closest(".app-frame"));
    if (typeof matchMedia === "undefined") return;
    const mq = matchMedia(DESK_MQ);
    const on = () => setBig(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [ref]);
  return wide && inFrame && big;
}
