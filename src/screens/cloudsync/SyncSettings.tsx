import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SqlDriver } from "../../db/driver";
import type { SecretStore } from "../../core/secretStore";
import type { Me } from "../../core/syncWire";
import { deviceFetch } from "../../platform/device";
import { failed, MsgLine, type Msg } from "../../ui/common";
import { StatusBadge } from "../../ui/controls";
import { Icon } from "../../ui/icons";
import { approvePairing, lookUpPairing, parsePairingCode, sessionApi, type SyncSession } from "../../domain/cloudsync/session";
import { lastCloudSync } from "../../domain/cloudsync/syncNow";
import { ConnectPanel } from "./ConnectPanel";
import { QrScanner } from "./QrScanner";

interface Props {
  db: SqlDriver;
  secrets: SecretStore;
  isNative: boolean;
  session: SyncSession | null;
  onSession: (s: SyncSession | null) => void;
  version: number;
}

const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never");

/** Settings > Sync & devices (docs/users.md sections 2.2 and 2.5). */
export function SyncSettings({ db, secrets, isNative, session, onSession, version }: Props) {
  if (!session) {
    return (
      <section className="card">
        <div className="card-head">
          <h2>Connect to sync</h2>
          <StatusBadge status="info">not connected</StatusBadge>
        </div>
        <p className="muted small">
          Sync keeps this device's data in step with your other phones and the web app. Everything is sealed on the device first: the server stores only what it
          cannot read.
        </p>
        <ConnectPanel secrets={secrets} isNative={isNative} onConnected={onSession} />
      </section>
    );
  }
  return <Connected db={db} session={session} version={version} />;
}

// Log out and Delete account went from this page on 29 Dec 2026 (the owner's ask).
function Connected({ db, session, version }: { db: SqlDriver; session: SyncSession; version: number }) {
  const fetchFn = deviceFetch({ connectTimeoutMs: 15_000, readTimeoutMs: 60_000 });
  const api = sessionApi(session, fetchFn);
  const [me, setMe] = useState<Me | null>(null);
  const [last, setLast] = useState<{ at: number | null; error: string | null }>({ at: null, error: null });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const load = useCallback(async () => {
    setLast(await lastCloudSync(db));
    try {
      setMe(await sessionApi(session, fetchFn).me());
    } catch (err) {
      setMsg(failed(err, "cloudsync"));
    }
    // fetchFn is made per render; the session is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, session]);

  useEffect(() => {
    void load();
  }, [load, version]);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "ok", text: ok });
      await load();
    } catch (err) {
      setMsg(failed(err, "cloudsync"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* One line: when it last synced (the owner's ask, 29 Dec 2026). */}
      <section className="card row">
        <h2 className="grow">Last sync</h2>
        {last.error ? <StatusBadge status="warning">failed</StatusBadge> : <span className="muted">{when(last.at)}</span>}
      </section>
      <section className="card" hidden={!last.error && !msg}>
        {last.error && <p className="warning small">{last.error}</p>}
        <MsgLine msg={msg} />
      </section>

      <AddDevice session={session} fetchFn={fetchFn} onAdded={load} />
      <Devices me={me} busy={busy} onRemove={(id, name) => void act(() => api.revokeDevice(id), `${name} removed. It cannot sync any more.`)} />
    </>
  );
}

function Devices({ me, busy, onRemove }: { me: Me | null; busy: boolean; onRemove: (id: string, name: string) => void }) {
  if (!me) return null;
  return (
    <section className="card">
      <h2>Devices</h2>
      <ul className="device-list">
        {/* A Claude sign-in holds a device token but is not a device: it shows in Connections (the owner's ask, 29 Dec 2026). */}
        {me.devices
          .filter((d) => d.addedBy !== "connector")
          .map((d) => (
            <li key={d.id} className="row">
              <span className="grow">
                <strong>{d.name}</strong>
                {d.current && <span className="muted small"> (this one)</span>}
                <br />
                <span className="muted small">
                  {d.kind}, added by {d.addedBy} on {new Date(d.createdAt).toLocaleDateString()} · last seen {when(d.lastSeenAt)}
                </span>
              </span>
              {!d.current && (
                <button type="button" className="secondary" disabled={busy} onClick={() => onRemove(d.id, d.name)}>
                  Remove
                </button>
              )}
            </li>
          ))}
      </ul>
    </section>
  );
}

/** Who asked to join, looked up from the code before anything is sent: the owner approves a name, not a code. */
interface Asking {
  code: string;
  deviceName: string;
  deviceKind: string;
}

function AddDevice({ session, fetchFn, onAdded }: { session: SyncSession; fetchFn: typeof fetch | undefined; onAdded: () => Promise<void> }) {
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  async function lookUp(c: string) {
    setBusy(true);
    setMsg(null);
    try {
      setAsking({ code: c, ...(await lookUpPairing(session, c, { fetchFn })) });
    } catch (err) {
      setMsg(failed(err, "cloudsync"));
    } finally {
      setBusy(false);
    }
  }

  function scanned(text: string): boolean {
    if (!parsePairingCode(text)) return false;
    setScanning(false);
    void lookUp(text);
    return true;
  }

  async function approve(a: Asking) {
    setBusy(true);
    try {
      const { deviceName } = await approvePairing(session, a.code, { fetchFn });
      setMsg({ kind: "ok", text: `${deviceName} is connected. It is downloading your data now.` });
      setAsking(null);
      setCode("");
      await onAdded();
    } catch (err) {
      setAsking(null);
      setMsg(failed(err, "cloudsync"));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void lookUp(code);
  }

  // A dark button above Devices, as Debug logs (the owner's ask, 29 Dec 2026): the card opens on a tap.
  if (!open && !asking)
    return (
      <button type="button" className="v-btn v-wide" style={{ marginBottom: 12 }} aria-expanded={false} onClick={() => setOpen(true)}>
        Add a device
      </button>
    );
  return (
    <section className="card">
      <div className="card-head">
        <h2>Add a device</h2>
        <button type="button" className="link small" onClick={() => (setOpen(false), setScanning(false), setTyping(false), setMsg(null))}>
          Close
        </button>
      </div>
      {asking ? (
        <div className="stack" aria-live="polite">
          <p>
            <b>{asking.deviceName}</b> wants to join your account.
          </p>
          <p className="muted small">
            It gets your keys and can read all your data. Approve only if that {asking.deviceKind === "phone" ? "phone" : "browser"} is in front of you and you
            just asked it to pair.
          </p>
          <div className="row">
            <button type="button" className="grow" disabled={busy} onClick={() => void approve(asking)}>
              {busy ? "Sending your keys…" : "Approve"}
            </button>
            <button type="button" className="secondary grow" disabled={busy} onClick={() => setAsking(null)}>
              Not this one
            </button>
          </div>
        </div>
      ) : scanning ? (
        <QrScanner accept={scanned} onCancel={() => setScanning(false)} hint="Point the camera at the QR code on the new phone or browser." />
      ) : (
        <div className="stack">
          <p className="muted small">The new phone or browser shows a pairing QR code beside Log in. Scan it here, or type the code under it.</p>
          <button type="button" className="with-icon" disabled={busy} onClick={() => (setMsg(null), setScanning(true))}>
            <Icon name="qr" size={20} />
            Scan the QR code
          </button>
          {/* A button like Scan the QR code, not a fold-out link (the owner, 29 Dec 2026). */}
          {!typing ? (
            <button type="button" className="with-icon" disabled={busy} onClick={() => (setMsg(null), setTyping(true))}>
              <Icon name="keyboard" size={20} />
              Type code
            </button>
          ) : (
            <form onSubmit={submit} className="stack">
              <input
                aria-label="Pairing code"
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="ABC234-XYZ567"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                required
              />
              <button type="submit" disabled={busy || !parsePairingCode(code)}>
                {busy ? "Checking the code…" : "Continue"}
              </button>
            </form>
          )}
        </div>
      )}
      <MsgLine msg={msg} />
    </section>
  );
}
