import type { IconName } from "../ui/icons";

/**
 * The app's sections (2.0, design canvas 23 Dec 2026). The phone has three tabs: Today, Food and
 * Meal prep. Today's photo opens Me (Activities and Weight), its gear opens Settings ("you"), and
 * How I feel opens from Settings. Activity, Journal and Coach are no longer sections.
 */
export type Tab = "today" | "food" | "prep" | "me" | "feel" | "you";

export interface TabItem {
  id: Tab;
  label: string;
  /** The label in the phone's tab bar. */
  short: string;
  icon: IconName;
  /** In the phone's tab bar. */
  phone: boolean;
  disabled?: boolean;
}

/** Every section, in the side menu's order. You sits apart, at the menu's foot (apps/web/SideNav.tsx). */
export const TABS: TabItem[] = [
  { id: "today", label: "Today", short: "Today", icon: "dashboard", phone: true },
  { id: "food", label: "Food", short: "Food", icon: "food", phone: true },
  { id: "prep", label: "Meal prep", short: "Meal prep", icon: "mealprep", phone: true },
  { id: "me", label: "Activities and weight", short: "Me", icon: "scale", phone: false },
  { id: "feel", label: "How I feel", short: "Feel", icon: "note", phone: false },
  { id: "you", label: "Settings", short: "Settings", icon: "settings", phone: false },
];

/** The sections to show: all of them (kept as a function for the targets that take a list). */
export const visibleTabs = (): TabItem[] => TABS;

export const DISABLED_HINT = "";
