import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SqlDriver } from "../../db/driver";
import { deviceId } from "../../db/settings";
import { backupFileName, saveBackupFile } from "../../platform/files";
import { failed, fmtDay, MsgLine, today, timeZone, type Msg } from "../../ui/common";
import { SecretInput, StatusBadge, Switch } from "../../ui/controls";
import { localDay } from "../../core/tz";
import { exportBackup, lastBackupSaved, markBackupSaved, restoreBackup, type RestoreReport } from "../../domain/backup/backup";
import { backUpToAccount, listAccountBackups, restoreFromAccount } from "../../domain/backup/accountBackups";
import type { SyncSession } from "../../domain/cloudsync/session";
import type { BackupInfo } from "../../core/syncWire";
import { deviceFetch } from "../../platform/device";
import { ALL_SCOPES, consentStatus, CONSENT_TEXT, recordConsent, type ConsentScope } from "../../domain/claude/consent";
import { listDisclosures, type Disclosure } from "../../domain/claude/store";
import { dataInventory, type InventoryRow } from "../../domain/settings/dataInventory";
import { BACKUP_FREQUENCIES, backupIsDue, getBackupFrequency, nextBackupDue, setBackupFrequency, type BackupFrequency } from "../../domain/backup/schedule";
import { loadBackupPassword, saveBackupPassword, type SecretStore } from "../../domain/settings/secrets";
import { Seg } from "../../ui/kit";

const SCOPE_TITLE: Record<ConsentScope, string> = {
  "claude.aggregates": "Questions and summaries",
  "claude.raw_series": "Detailed records",
  "claude.notes": "Your notes",
};

const CLASS_WORD: Record<Disclosure["dataClass"], string> = { aggregate: "summary", raw: "detailed", note: "notes", photo: "photo", file: "file" };
const SHOWN = 1;
/** The chat's opening snapshot names the tools it ran (domain/claude/context.ts); these say what each one is. */
const SNAPSHOT_PART: Record<string, string> = {
  list_metrics: "metric list",
  get_profile: "profile",
  list_goals: "goals",
  nutrition_summary: "today's food",
  workout_summary: "last week's workouts",
  meal_prep_stock: "meal prep stock",
};

/** "Meal photos" -> "meal photos", but a name keeps its capital ("Claude ..."). */
const lowerFirst = (s: string) => (/^(Claude|Coach)\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** Who sent it (the Chat tab or the connector, server/healthMcp.ts) and what, in plain words. */
function describe(summary: string): { via: string; what: string } {
  const connector = summary.startsWith("Connector: ");
  const what = connector ? summary.slice("Connector: ".length) : summary;
  const snapshot = /^Chat context: (.*)$/.exec(what);
  return {
    via: connector ? "Claude connector" : "Chat",
    what: snapshot
      ? `Opening snapshot: ${snapshot[1]
          .split(", ")
          .map((t) => SNAPSHOT_PART[t] ?? t.replaceAll("_", " "))
          .join(", ")}`
      : readableDays(what),
  };
}
/** "2026-12-28 to 2026-12-28 (5)" -> "Mon 28 Dec (5)": the server writes ISO days, the owner reads dates. */
const readableDays = (s: string) => s.replace(/(\d{4}-\d{2}-\d{2}) to \1\b/g, "$1").replace(/\d{4}-\d{2}-\d{2}/g, (d) => fmtDay(d));
/** "Today, 15:12", "Yesterday, 09:40" or the date: the board's way of saying when something left. */
function sentWhen(ms: number): string {
  const days = daysAgo(ms);
  const time = new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`);
const daysAgo = (ms: number) => Math.round((Date.parse(`${today()}T00:00:00Z`) - Date.parse(`${localDay(ms, timeZone())}T00:00:00Z`)) / 86_400_000);

/** What Claude may see and was sent, what is stored on this phone, and the encrypted backup. */
/** session: the account this device syncs with, which keeps and owns its backups (null when not connected). */
/**
 * Settings' "No backup yet" banner asks for a backup, then opens this page: the page is mounted
 * afresh, so the ask waits here rather than in Settings' state (story O09).
 */
let backUpAsked = false;
export function askBackUp(): void {
  backUpAsked = true;
}

export function PrivacySettings({
  db,
  secrets,
  onChanged,
  session,
}: {
  db: SqlDriver;
  secrets: SecretStore;
  onChanged: () => void;
  session: SyncSession | null;
}) {
  const [consent, setConsent] = useState<Record<ConsentScope, boolean> | null>(null);
  const [sent, setSent] = useState<Disclosure[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [lastBackup, setLastBackup] = useState<number | null>(null);
  const [consentMsg, setConsentMsg] = useState<Msg>(null);

  const load = useCallback(async () => {
    const [c, d, inv, b] = await Promise.all([consentStatus(db), listDisclosures(db), dataInventory(db), lastBackupSaved(db)]);
    setConsent(c);
    setSent(d);
    setInventory(inv);
    setLastBackup(b);
  }, [db]);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(scope: ConsentScope, granted: boolean) {
    try {
      await recordConsent(db, scope, granted, await deviceId(db));
      setConsent(await consentStatus(db));
      setConsentMsg({ kind: "ok", text: `${SCOPE_TITLE[scope]}: ${granted ? "allowed" : "not allowed"}. Your choice is kept with its date.` });
    } catch (err) {
      setConsentMsg(failed(err, "settings.privacy"));
    }
  }

  const stored = inventory.filter((r) => r.count > 0);
  const empty = inventory.filter((r) => r.count === 0);

  return (
    <div className="settings-cards">
      <section className="card">
        <h2>What Claude can see</h2>
        <p className="muted small">
          Claude reads nothing on its own: Even answers its questions with what you allow here, and lists every answer below. Change your mind any time.
        </p>
        {consent &&
          ALL_SCOPES.map((s) => (
            <Switch
              key={s}
              checked={consent[s]}
              onChange={(on) => void decide(s, on)}
              label={SCOPE_TITLE[s]}
              note={s === "claude.aggregates" ? "needed for any answer" : undefined}
              description={CONSENT_TEXT[s]}
            />
          ))}
        <MsgLine msg={consentMsg} />
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Sent to Claude recently</h2>
          {sent.length > 0 && <span className="muted small">{kb(sent.reduce((n, d) => n + d.bytes, 0))} in all</span>}
        </div>
        <p className="muted small">Each line is one answer Even gave Claude: when, what and how much.</p>
        {sent.length === 0 ? (
          <p className="sent-box muted small">Nothing yet.</p>
        ) : (
          <>
            <ul className="sent-box">
              {(showAll ? sent : sent.slice(0, SHOWN)).map((d) => {
                const { via, what } = describe(d.summary);
                return (
                  <li key={d.id}>
                    <span className="grow">
                      {sentWhen(d.sentAtMs)} · {what}
                    </span>
                    <span className="muted small">
                      {via}, {CLASS_WORD[d.dataClass]}, {kb(d.bytes)}
                    </span>
                  </li>
                );
              })}
            </ul>
            {sent.length > SHOWN && (
              <button type="button" className="link small accent" onClick={() => setShowAll(!showAll)}>
                {showAll ? "Show less" : `Show all ${sent.length}`}
              </button>
            )}
          </>
        )}
      </section>

      <Backup db={db} secrets={secrets} session={session} lastBackup={lastBackup} onSaved={load} onRestored={onChanged} />

      <section className="card">
        <div className="card-head">
          <h2>On this phone</h2>
        </div>
        <p className="muted small">
          In an encrypted database, on this device only. The Garmin key is in the secure storage, never in the database or a backup. Debug logs keep no health
          values; the newest 5,000 stay here.
        </p>
        {stored.length > 0 && (
          <table className="values">
            <tbody>
              {stored.map((r) => (
                <tr key={r.label}>
                  <td>
                    {r.label}
                    {r.from && r.to && (
                      <div className="muted small">
                        {fmtDay(r.from)} to {fmtDay(r.to)}
                      </div>
                    )}
                  </td>
                  <td className="num">{r.count.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {empty.length > 0 && <p className="muted small">Nothing stored yet: {empty.map((r) => lowerFirst(r.label.replace(/ \(.*\)$/, ""))).join(", ")}.</p>}
      </section>
    </div>
  );
}

/** When the next backup is due, in plain words (story O26). */
function nextText(ms: number | null): string {
  if (ms === null || ms <= Date.now()) return "The next one is due now.";
  const d = new Date(ms);
  return `The next one is due ${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}.`;
}

function Backup({
  db,
  secrets,
  session,
  lastBackup,
  onSaved,
  onRestored,
}: {
  db: SqlDriver;
  secrets: SecretStore;
  session: SyncSession | null;
  lastBackup: number | null;
  onSaved: () => Promise<void>;
  onRestored: () => void;
}) {
  const syncAccountId = session?.accountId ?? null;
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePw, setRestorePw] = useState("");
  const [backupMsg, setBackupMsg] = useState<Msg>(null);
  const [restoreMsg, setRestoreMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  // password: set or change the saved password (then back up if asked from Back up now).
  const [open, setOpen] = useState<"password" | "restore" | null>(null);
  const [afterPassword, setAfterPassword] = useState(false);
  const [freq, setFreq] = useState<BackupFrequency>("monthly");
  const [hasPw, setHasPw] = useState(false);
  const [copies, setCopies] = useState<BackupInfo[] | null>(null);

  const loadCopies = useCallback(async () => {
    if (!session) return setCopies(null);
    setCopies(await listAccountBackups(session, deviceFetch()).catch(() => null));
  }, [session]);
  useEffect(() => {
    void getBackupFrequency(db).then(setFreq);
    void loadBackupPassword(secrets).then((p) => setHasPw(p !== null));
    void loadCopies();
  }, [db, secrets, loadCopies]);

  async function pickFreq(f: BackupFrequency) {
    setFreq(f);
    await setBackupFrequency(db, f);
  }

  /** To the account when connected (encrypted here first), else a file to save. */
  async function backUp(password: string, toFile = false) {
    setBusy(true);
    try {
      if (session && !toFile) {
        await backUpToAccount(db, session, password, { fetchFn: deviceFetch() });
        setBackupMsg({ kind: "ok", text: "Backed up to your Even account." });
        await loadCopies();
      } else {
        const { text } = await exportBackup(db, password, { syncAccountId });
        await saveBackupFile(backupFileName(), text);
        await markBackupSaved(db);
        setBackupMsg({ kind: "ok", text: "Backup file made." });
      }
      await onSaved();
    } catch (err) {
      setBackupMsg(failed(err, "settings"));
    } finally {
      setBusy(false);
    }
  }

  async function backUpNow(toFile = false) {
    const saved = await loadBackupPassword(secrets);
    if (saved) return backUp(saved, toFile);
    setAfterPassword(true);
    setOpen("password");
  }

  // Asked from the banner: go straight to the password (the first time) or the backup itself.
  useEffect(() => {
    if (!backUpAsked) return;
    backUpAsked = false;
    void backUpNow();
    // Once, when the page opens from the banner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    if (pw !== pw2) return setBackupMsg({ kind: "error", text: "The two passwords differ." });
    try {
      // Kept in the phone's secure storage, so the next backups need no typing. Never in the database.
      await saveBackupPassword(secrets, pw);
      setHasPw(true);
    } catch (err) {
      return setBackupMsg(failed(err, "settings"));
    }
    const typed = pw;
    setPw("");
    setPw2("");
    setOpen(null);
    if (afterPassword) await backUp(typed);
    else setBackupMsg({ kind: "ok", text: "Password changed. Older backups still open with the password they were made with." });
    setAfterPassword(false);
  }

  async function restore(get: () => Promise<RestoreReport>) {
    setBusy(true);
    try {
      const report = await get();
      const total = Object.values(report.rows).reduce((a, b) => a + b, 0);
      setRestoreMsg({
        kind: "ok",
        text: `Restored ${total.toLocaleString()} rows from a backup made ${new Date(report.exportedAt).toLocaleString()}. Newer data on this phone was kept.`,
      });
      setRestorePw("");
      setRestoreFile(null);
      setOpen(null);
      onRestored();
      await onSaved();
    } catch (err) {
      setRestoreMsg(failed(err, "settings"));
    } finally {
      setBusy(false);
    }
  }
  /** The password typed, else the saved one: most restores are of this phone's own backups. */
  const restorePassword = async () => restorePw || (await loadBackupPassword(secrets)) || "";

  const age = lastBackup === null ? null : daysAgo(lastBackup);

  return (
    <section className="card backup-card">
      <div className="card-head">
        <h2>Backup</h2>
        {age === null ? (
          <StatusBadge status="warning">no backup yet</StatusBadge>
        ) : backupIsDue(freq, lastBackup) ? (
          <StatusBadge status="warning">{age} days old</StatusBadge>
        ) : (
          <StatusBadge status="good">{age === 0 ? "today" : age === 1 ? "yesterday" : `${age} days ago`}</StatusBadge>
        )}
      </div>
      <p className="muted small">
        {session
          ? "An encrypted copy of everything, kept in your Even account. It is locked with your backup password on this phone: the server cannot open it. Keys are not included."
          : "An encrypted copy of everything, as a file to keep somewhere else. Connect an Even account in Sync and devices to keep copies there by themselves. Keys are not included."}
      </p>
      <Seg
        label="How often"
        items={BACKUP_FREQUENCIES.map((f) => ({ id: f, label: f[0].toUpperCase() + f.slice(1) }))}
        value={freq}
        onChange={(f) => void pickFreq(f)}
      />
      <p className="muted small">
        {freq === "never"
          ? "No automatic backups or reminders."
          : session
            ? hasPw
              ? "Backs up by itself after a sync when one is due."
              : "Back up once to set the password, then it backs up by itself."
            : "When one is due, Settings says so."}
        {freq !== "never" && ` ${nextText(nextBackupDue(freq, lastBackup))}`}
      </p>
      {/* The password first, on a row of its own with what it is for (the owner's ask, 29 Dec 2026). */}
      <div className="row backup-pw">
        <span className="grow">
          <strong>Backup password</strong>
          <span className="muted small block">
            {hasPw ? "Saved on this phone, so backups need no typing." : "Not set yet. A backup is locked with it, and opening one needs it."}
          </span>
        </span>
        <button
          type="button"
          className={open === "password" ? undefined : "secondary"}
          aria-expanded={open === "password"}
          onClick={() => {
            setAfterPassword(false);
            setOpen(open === "password" ? null : "password");
          }}
        >
          {hasPw ? "Change" : "Set password"}
        </button>
      </div>
      <div className="actions">
        <button type="button" onClick={() => void backUpNow()} disabled={busy}>
          Back up now
        </button>
        <button
          type="button"
          className={open === "restore" ? undefined : "secondary"}
          aria-expanded={open === "restore"}
          onClick={() => setOpen(open === "restore" ? null : "restore")}
        >
          Restore a backup
        </button>
      </div>
      {session && (
        <button type="button" className="link accent small" onClick={() => void backUpNow(true)} disabled={busy}>
          Save a backup as a file
        </button>
      )}
      {open === "password" && (
        <form onSubmit={(e) => void savePassword(e)} className="stack fade-in">
          <p className="muted small">
            Kept in this phone's secure storage for the next backups. Without it a backup cannot be opened, so keep it somewhere too.
          </p>
          <label>
            Backup password
            <SecretInput value={pw} onChange={setPw} minLength={8} required autoComplete="new-password" />
          </label>
          <label>
            Repeat password
            <SecretInput value={pw2} onChange={setPw2} minLength={8} required autoComplete="new-password" />
          </label>
          <button type="submit" disabled={busy}>
            {afterPassword ? "Save and back up" : "Save password"}
          </button>
        </form>
      )}
      <MsgLine msg={backupMsg} />
      {open === "restore" && (
        <div className="stack fade-in">
          <p className="muted small">Merges a backup into this device: data already here stays, nothing is duplicated, and the newer copy of a row wins.</p>
          <label>
            Password{hasPw ? " (empty: the saved one)" : ""}
            <SecretInput value={restorePw} onChange={setRestorePw} autoComplete="off" />
          </label>
          {copies && copies.length > 0 && (
            <ul className="v-list">
              {copies.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    className="v-list-btn"
                    style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}
                    disabled={busy}
                    onClick={() => void restore(async () => restoreFromAccount(db, session!, b.id, await restorePassword(), deviceFetch()))}
                  >
                    <span>{new Date(b.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
                    <span className="muted small">{kb(b.bytes)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="file-button">
            <input type="file" accept="application/json,.json" onChange={(e) => setRestoreFile(e.target.files?.[0] ?? null)} disabled={busy} />
            {restoreFile ? restoreFile.name : "Choose a backup file (.json)"}
          </label>
          <button
            type="button"
            className="secondary"
            disabled={busy || !restoreFile}
            onClick={() => void restore(async () => restoreBackup(db, await restoreFile!.text(), await restorePassword(), { syncAccountId }))}
          >
            Restore the file
          </button>
        </div>
      )}
      <MsgLine msg={restoreMsg} />
    </section>
  );
}
