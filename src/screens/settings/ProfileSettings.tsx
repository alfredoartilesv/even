import { BodyUnits } from "./BodyUnits";
import { fmtWeight, type WeightUnit } from "../../core/units";
import { useCallback, useEffect, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import { googleSignIn, googleSignInAvailable, googleSignOut, googleWebClientId } from "../../platform/googleSignIn";
import { Seg } from "../../ui/kit";
import { failed, fmtDay, MsgLine, numOrNull, today, type Msg } from "../../ui/common";
import { getOwner, releaseOwnership, type Owner } from "../../domain/account/account";
import { signInWithGoogle, signOutOfGoogle } from "../../domain/account/service";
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

const BMI_WORD = { underweight: "underweight", healthy: "healthy range", overweight: "overweight", obese: "obese" } as const;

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

/** Who owns the data (Google account) and the profile the energy and body estimates use. */
/**
 * connected: this device syncs with an account. That account is the user (docs/users.md, one
 * identity), so the local Google owner below is only for a phone that never connects.
 */
export function ProfileSettings({
  db,
  onChanged,
  connected,
  onOpenSync,
}: {
  db: SqlDriver;
  onChanged: () => void;
  connected: boolean;
  onOpenSync: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(toDraft(EMPTY_PROFILE));
  const [saved, setSaved] = useState<Profile>(EMPTY_PROFILE);
  const [weight, setWeight] = useState<Weight | null>(null);
  const [owner, setOwner] = useState<Owner | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [accountMsg, setAccountMsg] = useState<Msg>(null);
  const [confirmRelease, setConfirmRelease] = useState(false);

  const load = useCallback(async () => {
    const [p, w, o] = await Promise.all([loadProfile(db), latestWeight(db, today()), getOwner(db)]);
    setSaved(p);
    setDraft(toDraft(p));
    setWeight(w);
    setOwner(o);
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

  async function signIn() {
    const res = await signInWithGoogle(db, { signIn: googleSignIn, webClientId: googleWebClientId! });
    if (res.status === "cancelled") return;
    if (res.status === "error") return setAccountMsg({ kind: "error", text: res.message });
    if (res.status === "other_owner") {
      return setAccountMsg({ kind: "error", text: `This phone's data belongs to ${res.ownerEmail ?? "another Google account"}. Sign in with that account.` });
    }
    setAccountMsg({ kind: "ok", text: res.status === "bound" ? "Signed in. This account now owns the data on this phone." : "Signed in." });
    await load();
  }

  // Live estimates follow the form, so the owner sees the effect before saving; a half-typed
  // value the form would refuse falls back to the saved profile.
  const live = liveEstimates(draft, saved, weight?.kg ?? null);
  const kcal = (n: number | null) => (n === null ? null : Math.round(n).toLocaleString());

  const unit = saved.weightUnit;
  const estimateRows: [string, string | null, string?][] = [
    ["Age", live.ageYears === null ? null : `${live.ageYears} years`],
    ["BMI", live.bmi ? live.bmi.value.toFixed(1) : null, live.bmi ? BMI_WORD[live.bmi.class] : undefined],
    ["Basal (BMR)", live.bmrKcal === null ? null : `${kcal(live.bmrKcal)} kcal`],
    ["Daily energy", live.tdeeKcal === null ? null : `${kcal(live.tdeeKcal)} kcal`],
    ["Calorie target", live.target ? `${kcal(live.target.kcal)} kcal` : null, live.target?.floored ? "held at BMR: the goal would need less" : undefined],
    ["Protein", live.proteinG === null ? null : `${live.proteinG} g a day`],
  ];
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

      <div className="v-targets-head">
        <span className="v-muted">Your estimates</span>
      </div>
      <ul className="v-list">
        {estimateRows.map(([label, value, note]) => (
          <li key={label} className="v-target-row">
            <span>
              {label}
              {note && <span className="v-muted v-row-sub">{note}</span>}
            </span>
            <b>{value ?? "–"}</b>
          </li>
        ))}
      </ul>
      <p className="v-muted v-small">
        {weight
          ? `From ${fmtWeight(weight.kg, unit)}, ${weight.source === "manual" ? "your last weigh-in" : "your scale or watch"}, ${fmtDay(weight.day)}.`
          : "No weight yet: it comes from a synced weigh-in or one you log."}
        {live.missing.length > 0 && ` Missing for the energy figures: ${live.missing.join(", ")}.`}
        {live.healthyWeight &&
          ` A healthy weight for your height (BMI 18.5 to 24.9) is ${fmtWeight(live.healthyWeight.minKg, unit)} to ${fmtWeight(live.healthyWeight.maxKg, unit)}; BMI does not tell fat from muscle.`}{" "}
        Mifflin-St Jeor, usually within about 10%, not medical advice. The target you follow is set in Settings &gt; Targets.
      </p>

      <div className="v-targets-head">
        <span className="v-muted">Account</span>
      </div>
      {connected ? (
        <div className="stack tight">
          <p className="muted small">
            Your Even account (the one this device syncs with) is managed in Sync &amp; devices: email, name, devices, passphrase and a linked Google account.
            Backups made here belong to it.
          </p>
          <button type="button" className="secondary" onClick={onOpenSync}>
            Open Sync &amp; devices
          </button>
        </div>
      ) : owner ? (
        <div className="card">
          <div className="row">
            <div className="grow">
              <strong>{owner.name ?? owner.email ?? "Google account"}</strong>
              {owner.email && owner.name && <div className="muted small">{owner.email}</div>}
              <div className="muted small">
                Owns this phone's data since {fmtDay(new Date(owner.boundAtMs).toISOString().slice(0, 10))} · {owner.signedIn ? "signed in" : "signed out"}
              </div>
            </div>
          </div>
          <div className="actions">
            {owner.signedIn ? (
              <button
                className="secondary"
                onClick={async () => {
                  await signOutOfGoogle(db, { signOut: googleSignOut });
                  setAccountMsg({ kind: "ok", text: "Signed out. Your data stays on this phone." });
                  await load();
                }}
              >
                Sign out
              </button>
            ) : (
              googleSignInAvailable && <button onClick={signIn}>Sign in again</button>
            )}
            {confirmRelease ? (
              <>
                <button
                  className="secondary danger"
                  onClick={async () => {
                    await releaseOwnership(db);
                    setConfirmRelease(false);
                    setAccountMsg({ kind: "ok", text: "Released. The next account that signs in will own this phone's data." });
                    await load();
                  }}
                >
                  Release ownership
                </button>
                <button className="secondary" onClick={() => setConfirmRelease(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button className="secondary danger" onClick={() => setConfirmRelease(true)}>
                Release…
              </button>
            )}
          </div>
          {confirmRelease && (
            <p className="warning small">
              Releasing unbinds this account. Nothing is deleted, but the next Google account that signs in becomes the owner of all the data here, and backups
              made under this account will not restore on a phone owned by another.
            </p>
          )}
        </div>
      ) : (
        <div className="stack tight">
          <p className="muted small">
            Optional. Signing in with Google ties this phone's data and backups to your account, so a backup only restores on a phone you own. No Google data is
            read beyond your name and email.
          </p>
          {googleSignInAvailable ? (
            <button onClick={signIn}>Sign in with Google</button>
          ) : (
            <p className="muted small">Google sign-in is available in the phone app built with a Google client id.</p>
          )}
        </div>
      )}
      <MsgLine msg={accountMsg} />
      <p className="v-muted v-small">Kept on this phone, in your Even account sealed like the rest, and in your backups. Every field is optional.</p>
    </div>
  );
}

/** "Lose 0.5 kg a week", or in pounds for an owner who weighs in pounds. */
function goalText(kg: number, unit: WeightUnit): string {
  if (kg === 0) return "Keep my weight";
  const amount = unit === "kg" ? `${Math.abs(kg)} kg` : fmtWeight(Math.abs(kg), "lb");
  return `${kg < 0 ? "Lose" : "Gain"} ${amount} a week`;
}
