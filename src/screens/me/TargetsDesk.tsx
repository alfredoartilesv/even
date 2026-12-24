import { useEffect, useState } from "react";
import { addDays } from "../../core/tz";
import type { SqlDriver } from "../../db/driver";
import { loadDashboardRange, type DashDay } from "../../domain/dashboard/dashboard";
import type { DailyTargets } from "../../domain/me/targets";
import { today } from "../../ui/common";
import { DeskBars, DeskCard, DeskLine } from "../../ui/desk";
import { fmtDM, fmtShort, int } from "../../ui/kit";

/**
 * Settings > Targets on a computer (web canvas, You A, 24 Dec 2026): the last 4 weeks against the
 * goals beside them, so a change to a goal can be weighed against how the days went.
 */
export function HowYouDid({ db, version, targets: t }: { db: SqlDriver; version: number; targets: DailyTargets }) {
  const [days, setDays] = useState<DashDay[] | null>(null);
  useEffect(() => {
    const now = today();
    void loadDashboardRange(db, "month", addDays(now, -27), now, now).then((d) => setDays(d.days));
  }, [db, version]);
  if (!days) return null;
  const names = days.map((d) => fmtShort(d.day));
  const labels = days.map((d, i) => (i % 7 === 0 ? fmtDM(d.day) : ""));
  const eaten = days.filter((d) => d.eatenKcal !== null);
  const under = t.kcal === null ? null : eaten.filter((d) => d.eatenKcal! <= t.kcal!).length;
  const protein = t.protein === null ? null : days.filter((d) => d.proteinG !== null && d.proteinG >= t.protein!).length;
  const steps = t.steps === null ? null : days.filter((d) => d.steps !== null && d.steps >= t.steps!).length;
  const said = [
    under !== null && `${under} of ${eaten.length} days at or under ${int(t.kcal!)}`,
    protein !== null && `protein met on ${protein}`,
    steps !== null && `steps on ${steps}`,
  ].filter(Boolean);
  return (
    <section className="v-desk-did" aria-label="How you did">
      <h2 className="v-h2" style={{ margin: 0 }}>
        How you did
      </h2>
      <p className="v-muted v-small" style={{ margin: "2px 0 4px" }}>
        The last 4 weeks{said.length ? `: ${said.join(" · ")}` : "."}
      </p>
      <DeskCard title="Calories" note={t.kcal !== null ? "goal dashed" : "a day"}>
        <DeskLine
          values={days.map((d) => d.eatenKcal)}
          labels={labels}
          names={names}
          fmt={(v) => `${int(v)} kcal`}
          label="Calories each day"
          color="var(--v-food)"
          target={t.kcal}
          height={100}
        />
      </DeskCard>
      <DeskCard title="Protein" note="g a day">
        <DeskBars values={days.map((d) => d.proteinG)} labels={labels} label="Protein each day" target={t.protein} height={90} />
      </DeskCard>
      <DeskCard title="Steps" note="a day">
        <DeskBars values={days.map((d) => d.steps)} labels={labels} label="Steps each day" color="var(--v-good)" target={t.steps} height={90} />
      </DeskCard>
    </section>
  );
}
