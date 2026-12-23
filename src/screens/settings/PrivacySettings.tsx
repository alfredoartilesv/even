import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SqlDriver } from "../../db/driver";
import { deviceId } from "../../db/settings";
import { backupFileName, saveBackupFile } from "../../platform/files";
import { failed, fmtDay, MsgLine, today, timeZone, type Msg } from "../../ui/common";
import { SecretInput, StatusBadge, Switch } from "../../ui/controls";
import { localDay } from "../../core/tz";
import { exportBackup, lastBackupSaved, markBackupSaved, restoreBackup } from "../../domain/backup/backup";
import { ALL_SCOPES, consentStatus, CONSENT_TEXT, recordConsent, type ConsentScope } from "../../domain/chat/consent";
import { listDisclosures, type Disclosure } from "../../domain/chat/store";
import { dataInventory, type InventoryRow } from "../../domain/settings/dataInventory";
import { BACKUP_FREQUENCIES, backupIsDue, getBackupFrequency, setBackupFrequency, type BackupFrequency } from "../../domain/backup/schedule";
import { loadBackupPassword, saveBackupPassword, type SecretStore } from "../../domain/settings/secrets";
import { Seg } from "../../ui/kit";

const SCOPE_TITLE: Record<ConsentScope, string> = {
  "claude.aggregates": "Questions and summaries",
  "claude.raw_series": "Detailed records",
  "claude.notes": "Your notes",
  "claude.photos": "Photos",
  "claude.files": "Files",
};

const CLASS_WORD: Record<Disclosure["dataClass"], string> = { aggregate: "summary", raw: "detailed", note: "notes", photo: "photo", file: "file" };
const SHOWN = 5;
/** The chat's opening snapshot names the tools it ran (domain/chat/context.ts); these say what each one is. */
const SNAPSHOT_PART: Record<string, string> = {
  list_metrics: "metric list",
  get_profile: "profile",
  list_goals: "goals",
  nutrition_summary: "today's food",
  workout_summary: "last week's workouts",
  meal_prep_stock: "meal prep stock",
};

/** "Meal photos" -> "meal photos", but "Data sent to Claude" keeps Claude. */
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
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
      : what,
  };
}
/** "Today, 15:12", "Yesterday, 09:40" or the date: the board's way of saying when something left. */
function sentWhen(ms: number): string {
  const days = daysAgo(ms);
  const time = new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
const daysAgo = (ms: number) => Math.round((Date.parse(`${today()}T00:00:00Z`) - Date.parse(`${localDay(ms, timeZone())}T00:00:00Z`)) / 86_400_000);

/** What Claude may see and was sent, what is stored on this phone, and the encrypted backup. */
/** syncAccountId: the account this device syncs with, which owns its backups (null when not connected). */
export function PrivacySettings({
  db,
  secrets,
  onChanged,
  syncAccountId,
}: {
  db: SqlDriver;
  secrets: SecretStore;
  onChanged: () => void;
  syncAccountId: string | null;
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
          Claude reads nothing on its own: the app answers its questions with what you allow here and records everything it sends. Change your mind any time.
        </p>
        {consent &&
          ALL_SCOPES.map((s) => (
            <Switch
              key={s}
              checked={consent[s]}
              onChange={(on) => void decide(s, on)}
              label={SCOPE_TITLE[s]}
              note={s === "claude.aggregates" ? "needed for any chat" : undefined}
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
        <p className="muted small">Every message shows exactly what left this device.</p>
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
                {showAll ? `Show the last ${SHOWN}` : `Show all ${sent.length}`}
              </button>
            )}
          </>
        )}
      </section>

      <Backup db={db} secrets={secrets} syncAccountId={syncAccountId} lastBackup={lastBackup} onSaved={load} onRestored={onChanged} />

      <section className="card">
        <div className="card-head">
          <h2>On this phone</h2>
        </div>
        <p className="muted small">
          In an encrypted database, on this phone only. Keys (Garmin, Claude) are in the phone's secure storage, never in the database or a backup. Logs keep no
          health values and are cleared when the app closes.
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

function Backup({
  db,
  secrets,
  syncAccountId,
  lastBackup,
  onSaved,
  onRestored,
}: {
  db: SqlDriver;
  secrets: SecretStore;
  syncAccountId: string | null;
  lastBackup: number | null;
  onSaved: () => Promise<void>;
  onRestored: () => void;
}) {
  const [exportPw, setExportPw] = useState("");
  const [exportPw2, setExportPw2] = useState("");
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePw, setRestorePw] = useState("");
  const [backupMsg, setBackupMsg] = useState<Msg>(null);
  const [restoreMsg, setRestoreMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<"backup" | "restore" | null>(null);
  const [freq, setFreq] = useState<BackupFrequency>("monthly");
  // Whether a password is saved: then Back up now needs no typing (2.0).
  const [hasPw, setHasPw] = useState(false);

  useEffect(() => {
    void getBackupFrequency(db).then(setFreq);
    void loadBackupPassword(secrets).then((p) => setHasPw(p !== null));
  }, [db, secrets]);

  async function pickFreq(f: BackupFrequency) {
    setFreq(f);
    await setBackupFrequency(db, f);
  }

  async function backUp(password: string) {
    setBusy(true);
    try {
      const { text, rows } = await exportBackup(db, password, { syncAccountId });
      await saveBackupFile(backupFileName(), text);
      await markBackupSaved(db);
      const total = Object.values(rows).reduce((a, b) => a + b, 0);
      setBackupMsg({ kind: "ok", text: `Backup created (${total.toLocaleString()} rows).` });
      setOpen(null);
      await onSaved();
    } catch (err) {
      setBackupMsg(failed(err, "settings"));
    } finally {
      setBusy(false);
    }
  }

  async function backUpNow() {
    const saved = await loadBackupPassword(secrets);
    if (saved) return backUp(saved);
    setOpen(open === "backup" ? null : "backup");
  }

  async function doExport(e: FormEvent) {
    e.preventDefault();
    if (exportPw !== exportPw2) return setBackupMsg({ kind: "error", text: "The two passwords differ." });
    try {
      // Saved once in the phone's secure storage, so the next backups need no typing.
      await saveBackupPassword(secrets, exportPw);
      setHasPw(true);
    } catch (err) {
      return setBackupMsg(failed(err, "settings"));
    }
    setExportPw("");
    setExportPw2("");
    await backUp(exportPw);
  }

  async function doRestore(e: FormEvent) {
    e.preventDefault();
    if (!restoreFile) return;
    setBusy(true);
    try {
      const report = await restoreBackup(db, await restoreFile.text(), restorePw, { syncAccountId });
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
        An encrypted copy of everything in the database: synced data, logs, notes, chats, your profile. Notes, logs and chats exist only on this device, so keep
        a copy somewhere else. Keys are not included.
      </p>
      <Seg
        label="How often"
        items={BACKUP_FREQUENCIES.map((f) => ({ id: f, label: f[0].toUpperCase() + f.slice(1) }))}
        value={freq}
        onChange={(f) => void pickFreq(f)}
      />
      <p className="muted small">
        {freq === "never"
          ? "No reminders. Back up when you choose."
          : `When one is due, Settings says so. ${hasPw ? "Back up now uses your saved password." : "Your first backup asks for a password and keeps it on this phone."}`}
      </p>
      <div className="actions">
        <button
          type="button"
          className={open === "backup" ? undefined : "secondary"}
          aria-expanded={open === "backup"}
          onClick={() => void backUpNow()}
          disabled={busy}
        >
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
      {open === "backup" && (
        <form onSubmit={doExport} className="stack fade-in">
          <p className="muted small">
            Saved in this phone's secure storage for the next backups. Without it a backup cannot be opened, so keep it somewhere too.
          </p>
          <label>
            Backup password
            <SecretInput value={exportPw} onChange={setExportPw} minLength={8} required autoComplete="new-password" />
          </label>
          <label>
            Repeat password
            <SecretInput value={exportPw2} onChange={setExportPw2} minLength={8} required autoComplete="new-password" />
          </label>
          <button type="submit" disabled={busy}>
            Create backup
          </button>
        </form>
      )}
      <MsgLine msg={backupMsg} />
      {open === "restore" && (
        <form onSubmit={doRestore} className="stack fade-in">
          <p className="muted small">Merges a backup into this device: data already here stays, nothing is duplicated, and the newer copy of a row wins.</p>
          <label className="file-button">
            <input type="file" accept="application/json,.json" onChange={(e) => setRestoreFile(e.target.files?.[0] ?? null)} disabled={busy} />
            {restoreFile ? restoreFile.name : "Choose a backup file (.json)"}
          </label>
          <label>
            Password
            <SecretInput value={restorePw} onChange={setRestorePw} required autoComplete="off" />
          </label>
          <button type="submit" className="secondary" disabled={busy || !restoreFile}>
            Restore
          </button>
        </form>
      )}
      <MsgLine msg={restoreMsg} />
    </section>
  );
}
