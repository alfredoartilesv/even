import { useState } from "react";

/** Activities, Weight or How I feel: the view last open on Activities and weight, kept on this device. */
type MeTab = "activities" | "weight" | "feel";
const KEY = "even.meTab";

const stored = (): MeTab => {
  try {
    const t = localStorage.getItem(KEY);
    return t === "weight" || t === "feel" ? t : "activities";
  } catch {
    return "activities";
  }
};

export function useStoredTab(): [MeTab, (t: MeTab) => void] {
  const [tab, setTab] = useState<MeTab>(stored);
  const set = (t: MeTab) => {
    setTab(t);
    try {
      localStorage.setItem(KEY, t);
    } catch {
      // Private mode: kept for this visit.
    }
  };
  return [tab, set];
}
