import { TABS, type Tab, type TabItem } from "./tabs";

/**
 * The three tabs (Today, Food, Meal prep), fixed to the bottom within thumb reach, as words only
 * (design canvas 2.0). The phone always has it; the web shows it while its side menu is not docked.
 */
export function TabBar({ tab, onTab, tabs = TABS }: { tab: Tab; onTab: (t: Tab) => void; tabs?: TabItem[] }) {
  return (
    <nav className="v-tabbar" aria-label="Main">
      {tabs
        .filter((t) => t.phone)
        .map((t) => (
          <button key={t.id} type="button" aria-current={tab === t.id ? "page" : undefined} onClick={() => onTab(t.id)}>
            {t.short}
          </button>
        ))}
    </nav>
  );
}
