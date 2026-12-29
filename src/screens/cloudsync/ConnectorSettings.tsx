import { Icon } from "../../ui/icons";
import { useCallback, useEffect, useState } from "react";
import { HEALTH_MCP_PATH, type McpGrant } from "../../core/syncWire";
import type { SqlDriver } from "../../db/driver";
import { hasConsent } from "../../domain/claude/consent";
import { sessionApi, type SyncSession } from "../../domain/cloudsync/session";
import { copyText, deviceFetch } from "../../platform/device";
import { failed, MsgLine, type Msg } from "../../ui/common";
import { ConnHead, DisconnectButton } from "../../ui/controls";

/**
 * Settings > Connections > Claude (docs/users.md section 10): Claude's own apps, on the owner's Claude
 * plan, ask about and add to Even's data through the sync server. Here the owner finds the address
 * to add in Claude, turns it on (the consents the server reads from the synced consents table),
 * and sees and cuts off its connections. The list of what Claude added, with Undo, went on 29 Dec 2026
 * at the owner's ask: what it logs is edited or deleted in Food like any entry.
 */

/** Claude's sign-ins (MCP grants), each with a Disconnect. Also the admin server's (AdminSettings). */
export function GrantList({ grants, onDisconnect }: { grants: McpGrant[]; onDisconnect: (g: McpGrant) => void }) {
  if (grants.length === 0) return null;
  return (
    <ul className="device-list">
      {grants.map((g) => (
        // Just the name and its Disconnect: no dates (the owner's ask, 29 Dec 2026).
        <li key={g.id} className="stack tight">
          <strong className="small">{g.clientName}</strong>
          <DisconnectButton label={`Disconnect ${g.clientName}`} onClick={() => onDisconnect(g)} />
        </li>
      ))}
    </ul>
  );
}

interface Props {
  db: SqlDriver;
  session: SyncSession | null;
  onConnect: () => void;
  /** Bumped after a sync, so changes Claude made show up. */
  version: number;
}

export function ConnectorSettings({ db, session, onConnect, version }: Props) {
  if (!session) {
    return (
      <section className="card">
        <ConnHead name="Claude MCP" tone="info" status="Off" note="Through Claude's own apps, on your Claude plan" />
        <p className="muted small">The connector reaches your data through your Even account: connect this device first.</p>
        <div className="actions">
          <button type="button" onClick={onConnect}>
            Set up sync
          </button>
        </div>
      </section>
    );
  }
  return <Connector db={db} session={session} version={version} />;
}

function Connector({ db, session, version }: { db: SqlDriver; session: SyncSession; version: number }) {
  const api = sessionApi(session, deviceFetch({ connectTimeoutMs: 15_000, readTimeoutMs: 30_000 }));
  // The web app talks to its own origin, so its session has no server address: Claude needs the full one.
  const url = `${(session.serverUrl || location.origin).replace(/\/+$/, "")}${HEALTH_MCP_PATH}`;
  const [allowed, setAllowed] = useState(false);
  const [grants, setGrants] = useState<McpGrant[]>([]);
  const [msg, setMsg] = useState<Msg>(null);

  const load = useCallback(async () => {
    setAllowed(await hasConsent(db, "claude.connector"));
    try {
      setGrants(await api.connectorGrants());
    } catch (err) {
      setMsg(failed(err, "settings.connector"));
    }
    // The api is made per render; the session is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, session]);

  useEffect(() => {
    void load();
  }, [load, version]);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "ok", text: ok });
      await load();
    } catch (err) {
      setMsg(failed(err, "settings.connector"));
    }
  }

  // One card for Claude (the owner's ask, 29 Dec 2026): green once a Claude sign-in is live, and each one's Disconnect in it.
  const connected = allowed && grants.length > 0;
  return (
    <>
      <section className="card">
        <ConnHead name="Claude MCP" tone={connected ? "good" : "info"} status={connected ? "Connected" : allowed ? "Not signed in yet" : "Off"} />
        {/* The address as one code line with its copy button at the end (the owner's ask, 29 Dec 2026). */}
        <span className="v-muted v-small">Address</span>
        <div className="code-copy">
          <code>{url}</code>
          <button
            type="button"
            aria-label="Copy address"
            onClick={() =>
              void copyText(url).then(
                () => setMsg({ kind: "ok", text: "Address copied." }),
                (err: unknown) => setMsg(failed(err, "settings.connector")),
              )
            }
          >
            <Icon name="copy" size={18} />
          </button>
        </div>
        <GrantList
          grants={grants}
          onDisconnect={(g) => void act(() => api.revokeConnectorGrant(g.id), `${g.clientName} is disconnected. It has to sign in again to reach your data.`)}
        />

        <MsgLine msg={msg} />
      </section>
    </>
  );
}
