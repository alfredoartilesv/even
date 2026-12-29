import { BodyUnits } from "./BodyUnits";
import { Estimates } from "./Estimates";
import { AccountLeave, AccountSignIn } from "../cloudsync/AccountSignIn";
import type { SecretStore } from "../../core/secretStore";
import type { SyncSession } from "../../domain/cloudsync/session";
import { fmtWeight, type WeightUnit } from "../../core/units";
import { useCallback, useEffect, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import { Seg } from "../../ui/kit";
import { failed, MsgLine, numOrNull, today, type Msg } from "../../ui/common";
import { latestWeight, type Weight } from "../../domain/alcohol/alcohol";
import { PhotoPicker } from "../me/avatar";
import {
  ACTIVITY_LABEL,
  ACTIVITY_LEVELS,
  EMPTY_PROFILE,
  estimates,
  loadProfile,
  profileSchema,
  saveProfile,
  type Profile,
} from "../../domain/settings/profile";

interface Draft {
  name: string;
  birthDate: string;
  sex: "" | "male" | "female";
  heightCm: string;
  activity: string;
  kgPerWeek: string;
}

const toDraft = (p: Profile): Draft => ({
  name: p.name ?? "",
  birthDate: p.birthDate ?? "",
  sex: p.sex ?? "",
  heightCm: p.heightCm === null ? "" : String(p.heightCm),
  activity: p.activity ?? "",
  kgPerWeek: String(p.kgPerWeek),
});

/** Bad numbers stay NaN so saveProfile refuses them with a message. */
const fromDraft = (d: Draft) => ({
  name: d.name.trim() || null,
  birthDate: d.birthDate || null,
  sex: d.sex || null,
  heightCm: numOrNull(d.heightCm),
  activity: d.activity || null,
  kgPerWeek: numOrNull(d.kgPerWeek) ?? 0,
});

function liveEstimates(draft: Draft, saved: Profile, weightKg: number | null) {
  const parsed = profileSchema.safeParse({ ...saved, ...fromDraft(draft) });
  try {
    return estimates(parsed.success ? parsed.data : saved, weightKg, today());
  } catch {
    // A birth date after today: show the saved figures until it is fixed.
    return estimates(saved, weightKg, today());
  }
}

/**
 * The profile the energy and body estimates use. The account and a phone's Google owner went from
 * here on 29 Dec 2026 at the owner's ask: Sync and devices holds the account.
 */
export function ProfileSettings({
  db,
  onChanged,
  secrets,
  session,
  onSession,
}: {
  db: SqlDriver;
  onChanged: () => void;
  secrets: SecretStore;
  session: SyncSession | null;
  onSession: (s: SyncSession | null) => void;
}) {
  const [draft, setDraft] = useState<Draft>(toDraft(EMPTY_PROFILE));
  const [saved, setSaved] = useState<Profile>(EMPTY_PROFILE);
  const [weight, setWeight] = useState<Weight | null>(null);
  const [msg, setMsg] = useState<Msg>(null);

  const load = useCallback(async () => {
    const [p, w] = await Promise.all([loadProfile(db), latestWeight(db, today())]);
    setSaved(p);
    setDraft(toDraft(p));
    setWeight(w);
  }, [db]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Each choice is saved as it is made, as on Targets (29 Dec 2026): no Save button to forget. */
  async function commit(next: Draft) {
    setDraft(next);
    try {
      // Merge into the saved profile: fields set elsewhere (sports, units) are kept.
      setSaved(await saveProfile(db, { ...saved, ...fromDraft(next) }, today()));
      setMsg(null);
      onChanged();
    } catch (err) {
      setMsg(failed(err, "settings.profile"));
    }
  }

  // Live estimates follow the form, so the owner sees the effect before saving; a half-typed
  // value the form would refuse falls back to the saved profile.
  const live = liveEstimates(draft, saved, weight?.kg ?? null);

  const unit = saved.weightUnit;
  return (
    <div className="v-targets v-profile">
      <PhotoPicker db={db} name={saved.name} onChanged={onChanged} />
      <div className="v-targets-head">
        <span className="v-muted">About you</span>
      </div>
      <ul className="v-list">
        <li className="v-target-row">
          <label htmlFor="profile-name">Name</label>
          <input
            id="profile-name"
            className="v-input v-row-input"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            onBlur={() => draft.name.trim() !== (saved.name ?? "") && void commit(draft)}
            autoComplete="given-name"
            maxLength={60}
          />
        </li>
        <li className="v-target-row">
          <label htmlFor="profile-birth">Birth date</label>
          <input
            id="profile-birth"
            type="date"
            className="v-input v-row-input"
            value={draft.birthDate}
            max={today()}
            onChange={(e) => void commit({ ...draft, birthDate: e.target.value })}
          />
        </li>
        <li className="v-target-row">
          <span>
            Sex<span className="v-muted v-row-sub">for the energy formula</span>
          </span>
          <Seg
            label="Sex, for the energy formula"
            items={[
              { id: "female", label: "Female" },
              { id: "male", label: "Male" },
            ]}
            value={draft.sex}
            onChange={(sex) => void commit({ ...draft, sex: draft.sex === sex ? "" : sex })}
          />
        </li>
        <li className="v-target-row">
          <label htmlFor="profile-activity">Activity</label>
          <select
            id="profile-activity"
            className="v-input v-row-input"
            value={draft.activity}
            onChange={(e) => void commit({ ...draft, activity: e.target.value })}
          >
            <option value="">Not set</option>
            {ACTIVITY_LEVELS.map((a) => (
              <option key={a} value={a}>
                {ACTIVITY_LABEL[a]}
              </option>
            ))}
          </select>
        </li>
        <li className="v-target-row">
          <label htmlFor="profile-goal">Weight goal</label>
          <select
            id="profile-goal"
            className="v-input v-row-input"
            value={draft.kgPerWeek}
            onChange={(e) => void commit({ ...draft, kgPerWeek: e.target.value })}
          >
            {["-1", "-0.75", "-0.5", "-0.25", "0", "0.25", "0.5"].map((v) => (
              <option key={v} value={v}>
                {goalText(Number(v), unit)}
              </option>
            ))}
          </select>
        </li>
      </ul>
      <MsgLine msg={msg} />

      <BodyUnits
        db={db}
        saved={saved}
        weight={weight}
        onSaved={(p) => {
          setSaved(p);
          setDraft((d) => ({ ...d, heightCm: p.heightCm === null ? "" : String(p.heightCm) }));
          void latestWeight(db, today()).then(setWeight);
          onChanged();
        }}
      />

      <Estimates live={live} weightKg={weight?.kg ?? null} unit={unit} goal={goalText(Number(draft.kgPerWeek) || 0, unit)} />
      {session && (
        <>
          <div className="v-targets-head">
            <span className="v-muted">Account</span>
          </div>
          <AccountSignIn secrets={secrets} session={session} onSession={onSession} />
          <AccountLeave secrets={secrets} session={session} onSession={onSession} />
        </>
      )}
    </div>
  );
}

/** "Lose 0.5 kg a week", or in pounds for an owner who weighs in pounds. */
function goalText(kg: number, unit: WeightUnit): string {
  if (kg === 0) return "Keep my weight";
  const amount = unit === "kg" ? `${Math.abs(kg)} kg` : fmtWeight(Math.abs(kg), "lb");
  return `${kg < 0 ? "Lose" : "Gain"} ${amount} a week`;
}
