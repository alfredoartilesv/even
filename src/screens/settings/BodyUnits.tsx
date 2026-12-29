import { useEffect, useState } from "react";
import { fmtHeight, fmtWeight, heightStepCm, weightStepKg, type HeightUnit, type WeightUnit } from "../../core/units";
import type { SqlDriver } from "../../db/driver";
import type { Weight } from "../../domain/alcohol/alcohol";
import { addMeasurement } from "../../domain/journal/entries";
import { saveProfile, type Profile } from "../../domain/settings/profile";
import { failed, MsgLine, timeZone, today, type Msg } from "../../ui/common";
import { Seg } from "../../ui/kit";

/**
 * You > Profile, Height and weight (handoff 0.7): the units read everywhere (saved at once), the
 * height (saved a moment after the last step) and a weigh-in for today (saved with its button,
 * since every weigh-in is a measurement of its own). Data stays in cm and kg.
 */
export function BodyUnits({ db, saved, weight, onSaved }: { db: SqlDriver; saved: Profile; weight: Weight | null; onSaved: (p: Profile) => void }) {
  const [height, setHeight] = useState(saved.heightCm ?? 175);
  const [kg, setKg] = useState(weight?.kg ?? 75);
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => setHeight(saved.heightCm ?? 175), [saved.heightCm]);
  useEffect(() => setKg(weight?.kg ?? 75), [weight?.kg]);

  const save = async (patch: Partial<Profile>, text: string) => {
    try {
      onSaved(await saveProfile(db, { ...saved, ...patch }, today()));
      setMsg({ kind: "ok", text });
    } catch (err) {
      setMsg(failed(err, "settings.units"));
    }
  };

  // The height is saved a moment after the last tap, so stepping 170 to 178 writes once.
  useEffect(() => {
    if (height === saved.heightCm || (saved.heightCm === null && height === 175)) return;
    const t = setTimeout(() => void save({ heightCm: Math.round(height) }, "Height saved."), 700);
    return () => clearTimeout(t);
    // save reads the latest saved profile; only a new height should start the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height]);

  const changed = weight === null || Math.abs(kg - weight.kg) >= 0.05;
  const step = (label: string, value: number, set: (n: number) => void, by: number, min: number, max: number, text: string) => (
    <span className="v-target-step">
      <button type="button" className="v-btn-2" aria-label={`${label}, less`} onClick={() => set(Math.max(min, value - by))}>
        −
      </button>
      <b className="v-target-val">{text}</b>
      <button type="button" className="v-btn-2" aria-label={`${label}, more`} onClick={() => set(Math.min(max, value + by))}>
        +
      </button>
    </span>
  );

  // Rows as on Targets (29 Dec 2026): the name on the left, its control on the right.
  return (
    <section aria-labelledby="body-units">
      <div className="v-targets-head">
        <span className="v-muted" id="body-units">
          Height and weight
        </span>
      </div>
      <ul className="v-list">
        <li className="v-target-row">
          <span>Height</span>
          {step("Height", height, setHeight, heightStepCm(saved.heightUnit), 120, 230, fmtHeight(height, saved.heightUnit))}
        </li>
        <li className="v-target-row">
          <span>
            Weight
            <span className="v-muted v-row-sub">{weight ? `Last weigh-in ${fmtWeight(weight.kg, saved.weightUnit)}` : "No weigh-in yet"}</span>
          </span>
          {step("Weight", kg, setKg, weightStepKg(saved.weightUnit), 30, 300, fmtWeight(kg, saved.weightUnit))}
        </li>
        {changed && (
          <li className="v-target-row">
            <span className="v-muted">Today's weigh-in</span>
            <button
              type="button"
              className="v-btn-2"
              onClick={async () => {
                try {
                  await addMeasurement(db, { kind: "weight", value: Number(kg.toFixed(1)), unit: "kg", timeZone: timeZone() });
                  setMsg({ kind: "ok", text: "Weigh-in saved for today." });
                  onSaved(saved);
                } catch (err) {
                  setMsg(failed(err, "settings.weight"));
                }
              }}
            >
              Save weigh-in
            </button>
          </li>
        )}
        <li className="v-target-row">
          <span>
            Units<span className="v-muted v-row-sub">everywhere in Even and in what Claude reports</span>
          </span>
          <span className="v-unit-pair">
            <Seg
              label="Height unit"
              items={[
                { id: "cm", label: "cm" },
                { id: "ftin", label: "ft" },
              ]}
              value={saved.heightUnit}
              onChange={(u: HeightUnit) => void save({ heightUnit: u }, "Height unit saved.")}
            />
            <Seg
              label="Weight unit"
              items={[
                { id: "kg", label: "kg" },
                { id: "lb", label: "lb" },
              ]}
              value={saved.weightUnit}
              onChange={(u: WeightUnit) => void save({ weightUnit: u }, "Weight unit saved.")}
            />
          </span>
        </li>
      </ul>
      <MsgLine msg={msg} />
    </section>
  );
}
