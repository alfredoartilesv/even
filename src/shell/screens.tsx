import { lazy, type ComponentType } from "react";

/** Today is in the first bundle: it is what opens. */
export { TodayScreen, forgetTodayView } from "../screens/today/TodayScreen";

/**
 * Every screen but the Dashboard, loaded on first use: the app starts with a third of its code
 * (the Claude SDK alone was half the bundle). preloadScreens() fetches the rest once the
 * Dashboard is up. A screen whose code is already here renders straight away: React.lazy would
 * suspend on its first render anyway, and React keeps a suspended screen's fallback up for at
 * least 300 ms, which made every first tap that much slower.
 */
function screen<P extends object>(loader: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null;
  const load = () => loader().then((c) => (loaded = c));
  const Lazy = lazy(() => load().then((c) => ({ default: c })));
  function Screen(props: P) {
    const Component = loaded ?? Lazy;
    return <Component {...props} />;
  }
  return Object.assign(Screen, { load });
}

export const MealPrepScreen = screen(() => import("../screens/mealprep/MealPrepScreen").then((m) => m.MealPrepScreen));
export const FoodHome = screen(() => import("../screens/food/FoodHome").then((m) => m.FoodHome));
export const MeHome = screen(() => import("../screens/me/MeHome").then((m) => m.MeHome));
export const FeelScreen = screen(() => import("../screens/feel/FeelScreen").then((m) => m.FeelScreen));
/** Quick add: the phone's Add sheet and Today's bar on a wide screen (screens/add). */
export const QuickAdd = screen(() => import("../screens/add/QuickAdd").then((m) => m.QuickAdd));
/** First run: connect the data and Coach, then units, body and targets (screens/start). */
export const FirstRun = screen(() => import("../screens/start/FirstRun").then((m) => m.FirstRun));
export const SettingsScreen = screen(() => import("../screens/settings/SettingsScreen").then((m) => m.SettingsScreen));
export const TargetsPage = screen(() => import("../screens/me/TargetsPage").then((m) => m.TargetsPage));
export const MeScreen = screen(() => import("../screens/me/MeScreen").then((m) => m.MeScreen));
export const LogsScreen = screen(() => import("../screens/logs/LogsScreen").then((m) => m.LogsScreen));
/** The web app's first screen; on the phone it is part of You > Sync & devices. */
export const ConnectPanel = screen(() => import("../screens/cloudsync/ConnectPanel").then((m) => m.ConnectPanel));

const ALL = [MealPrepScreen, FoodHome, MeHome, FeelScreen, SettingsScreen, MeScreen, LogsScreen];

/**
 * Fetch the other screens once the Dashboard shows its first numbers (mark even:dashboard-ready),
 * then when the phone is idle: parsing them earlier would compete with the Dashboard's own start.
 */
export function preloadScreens(): void {
  const run = () => ALL.forEach((s) => void s.load());
  const idle = () => ("requestIdleCallback" in window ? requestIdleCallback(run, { timeout: 2000 }) : setTimeout(run, 500));
  if (performance.getEntriesByName("even:dashboard-ready").length) return void idle();
  const seen = new PerformanceObserver((list) => {
    if (!list.getEntries().some((e) => e.name === "even:dashboard-ready")) return;
    seen.disconnect();
    idle();
  });
  seen.observe({ type: "mark" });
  // Started on another tab (the Dashboard never shown): still fetch them, a little later.
  setTimeout(() => {
    seen.disconnect();
    idle();
  }, 5000);
}
