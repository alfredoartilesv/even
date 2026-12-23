import type { FrameProps } from "../../shell/target";
import { TabBar } from "../../shell/TabBar";

export { TabBar };

/** Android's frame: the page, with the three tabs under it. There is no Add button: each section adds in place. */
export function TabBarFrame({ tab, onTab, tabs, children }: FrameProps) {
  return (
    <>
      {children}
      <TabBar tab={tab} onTab={onTab} tabs={tabs} />
    </>
  );
}
