import { useCallback, useEffect, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import { failed, fmtDay, MsgLine, today, timeZone, type Msg } from "../../ui/common";
import { SecretInput, StatusBadge } from "../../ui/controls";
import { localDay } from "../../core/tz";
import { lastBackupSaved } from "../../domain/backup/backup";
import { backUpToAccount, listAccountBackups, OldBackupPasswordNeeded, restoreFromAccount } from "../../domain/backup/accountBackups";
import type { SyncSession } from "../../domain/cloudsync/session";
import type { BackupInfo } from "../../core/syncWire";
import { deviceFetch } from "../../platform/device";
import { dataInventory, type InventoryRow } from "../../domain/settings/dataInventory";
import { BACKUP_FREQUENCIES, backupIsDue, getBackupFrequency, nextBackupDue, setBackupFrequency, type BackupFrequency } from "../../domain/backup/schedule";
import { loadBackupPassword, type SecretStore } from "../../domain/settings/secrets";
import { Seg } from "../../ui/kit";

/** "Meal photos" -> "meal photos", but a name keeps its capital ("Claude ..."). */
const lowerFirst = (s: string) => (/^(Claude|Coach)\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`);
const daysAgo = (ms: number) => Math.round((Date.parse(`${today()}T00:00:00Z`) - Date.parse(`${localDay(ms, timeZone())}T00:00:00Z`)) / 86_400_000);

/** The encrypted backup and what is stored on this phone. The list of what was sent to Claude went on 29 Dec 2026 (the owner's ask); every send is still recorded (`ai_disclosures`). */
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
  const [inventory, setInventory] = useState<InventoryRow[]>([]);
  const [lastBackup, setLastBackup] = useState<number | null>(null);

  const load = useCallback(async () => {
    const [inv, b] = await Promise.all([dataInventory(db), lastBackupSaved(db)]);
    setInventory(inv);
    setLastBackup(b);
  }, [db]);

  useEffect(() => {
    void load();
  }, [load]);

  const stored = inventory.filter((r) => r.count > 0);
  const empty = inventory.filter((r) => r.count === 0);

  return (
    <div className="settings-cards">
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

/**
 * The backup, kept in the Even account only and sealed with the account's own key: no file and no
 * password (the owner's ask, 29 Dec 2026). A backup made before then may still need its old backup
 * password: the one saved on this phone is tried first, and only if that fails is it asked for.
 */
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
  const [backupMsg, setBackupMsg] = useState<Msg>(null);
  const [restoreMsg, setRestoreMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [freq, setFreq] = useState<BackupFrequency>("monthly");
  const [copies, setCopies] = useState<BackupInfo[] | null>(null);
  // A backup made with an old backup password the phone no longer holds: which one, and what is typed.
  const [oldFor, setOldFor] = useState<string | null>(null);
  const [oldPw, setOldPw] = useState("");

  const loadCopies = useCallback(async () => {
    if (!session) return setCopies(null);
    setCopies(await listAccountBackups(session, deviceFetch()).catch(() => null));
  }, [session]);
  useEffect(() => {
    void getBackupFrequency(db).then(setFreq);
    void loadCopies();
  }, [db, loadCopies]);

  async function pickFreq(f: BackupFrequency) {
    setFreq(f);
    await setBackupFrequency(db, f);
  }

  async function backUpNow() {
    if (!session) return;
    setBusy(true);
    try {
      await backUpToAccount(db, session, { fetchFn: deviceFetch() });
      setBackupMsg({ kind: "ok", text: "Backed up to your Even account." });
      await loadCopies();
      await onSaved();
    } catch (err) {
      setBackupMsg(failed(err, "settings"));
    } finally {
      setBusy(false);
    }
  }

  // Asked from the banner: back up straight away.
  useEffect(() => {
    if (!backUpAsked) return;
    backUpAsked = false;
    void backUpNow();
    // Once, when the page opens from the banner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function restore(id: string, typed?: string) {
    if (!session) return;
    setBusy(true);
    try {
      const report = await restoreFromAccount(db, session, id, { oldPasswords: [typed ?? null, await loadBackupPassword(secrets)], fetchFn: deviceFetch() });
      const total = Object.values(report.rows).reduce((a, b) => a + b, 0);
      setRestoreMsg({
        kind: "ok",
        text: `Restored ${total.toLocaleString()} rows from a backup made ${new Date(report.exportedAt).toLocaleString()}. Newer data on this phone was kept.`,
      });
      setOldFor(null);
      setOldPw("");
      setRestoring(false);
      onRestored();
      await onSaved();
    } catch (err) {
      if (err instanceof OldBackupPasswordNeeded) setOldFor(id);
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
      {!session ? (
        <p className="muted small">Backups are kept in your Even account. Connect one in Sync and devices to back up.</p>
      ) : (
        <>
          <p className="muted small">
            An encrypted copy of everything, kept in your Even account and locked with your account's own key: the server cannot open it, and any of your
            devices can restore it. Keys are not included.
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
              : `Backs up by itself after a sync when one is due. ${nextText(nextBackupDue(freq, lastBackup))}`}
          </p>
          <div className="actions two">
            <button type="button" onClick={() => void backUpNow()} disabled={busy}>
              Back up now
            </button>
            <button type="button" className={restoring ? undefined : "secondary"} aria-expanded={restoring} onClick={() => setRestoring(!restoring)}>
              Restore a backup
            </button>
          </div>
          <MsgLine msg={backupMsg} />
          {restoring && (
            <div className="stack fade-in">
              <p className="muted small">Merges a backup into this device: data already here stays, nothing is duplicated, and the newer copy of a row wins.</p>
              {copies && copies.length > 0 ? (
                <ul className="v-list">
                  {copies.map((b) => (
                    <li key={b.id}>
                      <button
                        type="button"
                        className="v-list-btn"
                        style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}
                        disabled={busy}
                        onClick={() => void restore(b.id)}
                      >
                        <span>{new Date(b.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
                        <span className="muted small">{kb(b.bytes)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">No backups in your account yet.</p>
              )}
              {oldFor && (
                <form
                  className="stack tight"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void restore(oldFor, oldPw);
                  }}
                >
                  <label>
                    Its old backup password
                    <SecretInput value={oldPw} onChange={setOldPw} autoComplete="off" required />
                  </label>
                  <button type="submit" disabled={busy || !oldPw}>
                    Restore it
                  </button>
                </form>
              )}
            </div>
          )}
          <MsgLine msg={restoreMsg} />
        </>
      )}
    </section>
  );
}
