import { useCallback, useEffect, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import type { SyncSession } from "../../domain/cloudsync/session";
import { addMeasurement } from "../../domain/journal/entries";
import { setTarget, type TargetKey } from "../../domain/me/targets";
import { latestWeighIn } from "../../domain/me/weight";
import { finishFirstRun } from "../../domain/settings/onboarding";
import { loadProfile, saveProfile } from "../../domain/settings/profile";
import type { SecretStore } from "../../domain/settings/secrets";
import { failed, MsgLine, timeZone, today, type Msg } from "../../ui/common";
import { Stepper } from "../../ui/controls";
import { Title, WelcomeRings } from "../../ui/kit";
import { GarminSync } from "../settings/ConnectionSettings";

interface Props {
  db: SqlDriver;
  secrets: SecretStore;
  isNative: boolean;
  session: SyncSession | null;
  /** After a key is saved, so the shell reads the connections again. */
  onChanged: () => void;
  /** Garmin connected: the first sync starts while the owner fills in the rest. */
  onConnected: () => void;
  /** Done (or skipped): Today opens, or Settings > Connections when the owner chose to connect Claude. */
  onDone: (then?: "connections") => void;
}

/** Welcome, Garmin, About you (only when Garmin did not send height or weight), Claude, Targets. */
type Step = "welcome" | "garmin" | "you" | "claude" | "targets";
const BARS: Step[] = ["welcome", "garmin", "claude", "targets"];

const TARGETS: { key: TargetKey; label: string; unit: string; step: number; start: number; min: number; max: number }[] = [
  { key: "kcal", label: "Calories", unit: "kcal a day", step: 50, start: 2300, min: 1000, max: 6000 },
  { key: "protein", label: "Protein", unit: "g a day", step: 5, start: 150, min: 20, max: 400 },
  { key: "drinks", label: "Drinks", unit: "a week, at most", step: 1, start: 10, min: 0, max: 50 },
  { key: "steps", label: "Steps", unit: "a day", step: 500, start: 10000, min: 1000, max: 50000 },
];

const TEXT: Record<Step, [string, string]> = {
  welcome: ["What you eat, what you burn", "Even puts your food and your watch on one page. You tell Claude what you had. Even keeps the count."],
  garmin: ["Connect your watch", "Calories burned, steps, sleep and Body Battery come from Garmin."],
  you: ["About you", "Even needs your height and weight to estimate what you burn."],
  claude: ["Connect Claude", "Say or photograph what you eat and drink. Claude estimates it and logs it here."],
  targets: ["Your targets", "You can change them later in Settings."],
};

/**
 * First use (2.0, boards Start1 to Start4 and StartYou), once per install: four steps, each can be
 * skipped. Height and weight come from Garmin; only when one is missing does a step ask for it.
 * Everything here can be changed later in Settings.
 */
export function FirstRun({ db, secrets, isNative, session, onChanged, onConnected, onDone }: Props) {
  const [step, setStep] = useState<Step>("welcome");
  const [known, setKnown] = useState({ height: false, weight: false });
  const [height, setHeight] = useState("");
  const [weight, setWeight] = useState("");
  const [targets, setTargets] = useState<Record<TargetKey, number>>(
    () => Object.fromEntries(TARGETS.map((t) => [t.key, t.start])) as Record<TargetKey, number>,
  );
  const [claude, setClaude] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, setSaving] = useState(false);

  const readKnown = useCallback(async () => {
    const [p, w] = await Promise.all([loadProfile(db), latestWeighIn(db, today())]);
    const k = { height: p.heightCm !== null, weight: w !== null };
    setKnown(k);
    return k;
  }, [db]);
  useEffect(() => {
    void readKnown();
  }, [readKnown]);

  const num = (s: string) => {
    const n = Number(s.replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  async function next() {
    setMsg(null);
    if (step === "welcome") return setStep("garmin");
    if (step === "garmin") {
      const k = await readKnown();
      return setStep(k.height && k.weight ? "claude" : "you");
    }
    if (step === "you") return setStep("claude");
    if (step === "claude") return setStep("targets");
  }
  function back() {
    setMsg(null);
    setStep(step === "claude" ? (known.height && known.weight ? "garmin" : "you") : step === "you" ? "garmin" : step === "targets" ? "claude" : "welcome");
  }

  async function start() {
    setSaving(true);
    try {
      const day = today();
      const h = num(height);
      const w = num(weight);
      if (!known.height && h !== null && h >= 100 && h <= 250) {
        const profile = await loadProfile(db);
        await saveProfile(db, { ...profile, heightCm: Math.round(h) }, day);
      }
      if (!known.weight && w !== null && w >= 30 && w <= 300) {
        await addMeasurement(db, { kind: "weight", value: Number(w.toFixed(1)), unit: "kg", timeZone: timeZone() });
      }
      for (const t of TARGETS) await setTarget(db, t.key, targets[t.key], day);
      await finishFirstRun(db);
      onChanged();
      onDone(claude ? "connections" : undefined);
    } catch (err) {
      setMsg(failed(err, "firstrun"));
      setSaving(false);
    }
  }

  const at = step === "you" ? 1 : BARS.indexOf(step);
  const youReady = (known.height || num(height) !== null) && (known.weight || num(weight) !== null);
  const nextLabel =
    step === "welcome" ? "Start" : step === "claude" ? (claude ? "Next" : "Skip for now") : step === "you" && !youReady ? "Skip for now" : "Next";
  const [title, text] = TEXT[step];

  return (
    <main className="v-page v-start" data-area="today">
      <div className="v-start-bars" role="progressbar" aria-label="Step" aria-valuemin={1} aria-valuemax={4} aria-valuenow={at + 1}>
        {BARS.map((b, i) => (
          <span key={b} className={i <= at ? "on" : ""} />
        ))}
      </div>
      <div className="v-start-body">
        <Title>{title}</Title>
        <p className="v-muted v-start-text">{text}</p>

        {step === "welcome" && <WelcomeRings />}

        {step === "garmin" && <GarminSync db={db} secrets={secrets} isNative={isNative} session={session} onChanged={onChanged} onConnected={onConnected} />}

        {step === "you" && (
          <div>
            {!known.height && (
              <label className="v-field">
                Height, cm
                <input type="text" inputMode="decimal" value={height} placeholder="170" onChange={(e) => setHeight(e.target.value.replace(/[^0-9.,]/g, ""))} />
              </label>
            )}
            {!known.weight && (
              <label className="v-field">
                Weight, kg
                <input type="text" inputMode="decimal" value={weight} placeholder="70" onChange={(e) => setWeight(e.target.value.replace(/[^0-9.,]/g, ""))} />
              </label>
            )}
          </div>
        )}

        {step === "claude" && (
          <div className="v-quiet">
            <b style={{ display: "block", fontSize: 18 }}>Claude</b>
            <span style={{ display: "block", margin: "4px 0 14px", lineHeight: 1.45 }}>
              {claude ? "After the targets, Settings opens on Connections to add Even to Claude." : "You choose what it can see and do."}
            </span>
            <button type="button" className={claude ? "v-btn-2 v-wide" : "v-btn v-wide"} onClick={() => setClaude(!claude)}>
              {claude ? "Not now" : "Connect"}
            </button>
          </div>
        )}

        {step === "targets" && (
          <div>
            {TARGETS.map((t) => (
              <div key={t.key} className="v-start-target">
                <span>
                  <span style={{ display: "block", fontSize: 16 }}>{t.label}</span>
                  <span className="v-muted v-small">{t.unit}</span>
                </span>
                <Stepper
                  label={t.label}
                  value={targets[t.key]}
                  onChange={(n) => setTargets({ ...targets, [t.key]: n })}
                  min={t.min}
                  max={t.max}
                  step={t.step}
                  format={(n) => n.toLocaleString()}
                />
              </div>
            ))}
          </div>
        )}
        <MsgLine msg={msg} />
      </div>

      <div className="v-start-actions">
        {step === "targets" ? (
          <button type="button" className="v-btn v-wide" disabled={saving} onClick={() => void start()}>
            {saving ? "Saving…" : "Start"}
          </button>
        ) : (
          <button type="button" className="v-btn v-wide" onClick={() => void next()}>
            {nextLabel}
          </button>
        )}
        {step !== "welcome" && (
          <button type="button" className="v-link" onClick={back}>
            Back
          </button>
        )}
      </div>
    </main>
  );
}
