/**
 * Which section takes the phone tab bar's fourth button, Activity or Meal prep (You > About). The
 * UX audit (6 Dec 2026) found Activity, the home of the Garmin data, had no place in the bar while
 * Meal prep, used a few times a week, had one; the owner picks. Activity by default. A display
 * choice of this device, so it lives in localStorage like the theme (ui/theme.ts).
 */
export type TabSlot = "activity" | "prep";

const KEY = "even.tabSlot";
/** Sent on window when the choice changes, so the shell redraws the bar at once. */
export const TAB_SLOT_EVENT = "even:tabslot";

export function storedTabSlot(): TabSlot {
  try {
    return localStorage.getItem(KEY) === "prep" ? "prep" : "activity";
  } catch {
    return "activity";
  }
}

export function saveTabSlot(slot: TabSlot): void {
  try {
    if (slot === "activity") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, slot);
  } catch {
    // Private mode: the choice holds for this visit only, through the event.
  }
  window.dispatchEvent(new CustomEvent(TAB_SLOT_EVENT, { detail: slot }));
}
