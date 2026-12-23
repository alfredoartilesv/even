import type { FrameProps } from "../../shell/target";
import { TABS, type Tab, type TabItem } from "../../shell/tabs";

/**
 * The phone's three tabs (Today, Food, Meal prep), fixed to the bottom within thumb reach, as
 * words only (design canvas). There is no Add button: each section adds in place.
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

/** Android's frame: the page, with the tab bar under it. */
export function TabBarFrame({ tab, onTab, tabs, children }: FrameProps) {
  return (
    <>
      {children}
      <TabBar tab={tab} onTab={onTab} tabs={tabs} />
    </>
  );
}
