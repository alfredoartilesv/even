import { useCallback, useEffect, useState } from "react";
import { HEALTH_MCP_PATH, type McpGrant } from "../../core/syncWire";
import type { SqlDriver } from "../../db/driver";
import { deviceId } from "../../db/settings";
import {
  ALL_SCOPES,
  CONNECTOR_TEXT,
  CONSENT_TEXT,
  consentStatus,
  hasConsent,
  recordConsent,
  type ConnectorScope,
  type ConsentScope,
} from "../../domain/claude/consent";
import { sessionApi, type SyncSession } from "../../domain/cloudsync/session";
import { deviceFetch, shareText } from "../../platform/device";
import { failed, MsgLine, type Msg } from "../../ui/common";
import { ConnHead, DisconnectButton, Switch } from "../../ui/controls";

/**
 * Settings > Connections > Claude (docs/users.md section 10): Claude's own apps, on the owner's Claude
 * plan, ask about and add to Even's data through the sync server. Here the owner finds the address
 * to add in Claude, turns it on (the consents the server reads from the synced consents table),
 * and sees and cuts off its connections. The list of what Claude added, with Undo, went on 29 Dec 2026
 * at the owner's ask: what it logs is edited or deleted in Food like any entry.
 */

const SCOPE_TITLE: Record<ConsentScope, string> = {
  "claude.aggregates": "Questions and summaries",
  "claude.raw_series": "Detailed records",
  "claude.notes": "Your notes",
};

const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never");

/** Claude's sign-ins (MCP grants), each with a Disconnect. Also the admin server's (AdminSettings). */
export function GrantList({ grants, onDisconnect }: { grants: McpGrant[]; onDisconnect: (g: McpGrant) => void }) {
  if (grants.length === 0) return null;
  return (
    <ul className="device-list">
      {grants.map((g) => (
        <li key={g.id} className="stack tight">
          <span className="small">
            <strong>{g.clientName}</strong>
            <br />
            <span className="muted">
              connected {when(g.createdAt)} · last used {when(g.lastUsedAt)}
            </span>
          </span>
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
  /** Sync now: the server reads the consents from the synced rows, and the connector's changes arrive that way. */
  onSync: () => Promise<void>;
  /** Bumped after a sync, so changes Claude made show up. */
  version: number;
}

export function ConnectorSettings({ db, session, onConnect, onSync, version }: Props) {
  if (!session) {
    return (
      <section className="card">
        <ConnHead name="Claude" tone="info" status="Off" note="Through Claude's own apps, on your Claude plan" />
        <p className="muted small">The connector reaches your data through your Even account: connect this device first.</p>
        <div className="actions">
          <button type="button" onClick={onConnect}>
            Set up sync
          </button>
        </div>
      </section>
    );
  }
  return <Connector db={db} session={session} onSync={onSync} version={version} />;
}

function Connector({ db, session, onSync, version }: { db: SqlDriver; session: SyncSession; onSync: () => Promise<void>; version: number }) {
  const api = sessionApi(session, deviceFetch({ connectTimeoutMs: 15_000, readTimeoutMs: 30_000 }));
  // The web app talks to its own origin, so its session has no server address: Claude needs the full one.
  const url = `${(session.serverUrl || location.origin).replace(/\/+$/, "")}${HEALTH_MCP_PATH}`;
  const [on, setOn] = useState<Record<ConnectorScope, boolean> | null>(null);
  const [see, setSee] = useState<Record<ConsentScope, boolean> | null>(null);
  const [grants, setGrants] = useState<McpGrant[]>([]);
  const [msg, setMsg] = useState<Msg>(null);

  const load = useCallback(async () => {
    const [connector, changesOn, editsOn, kinds] = await Promise.all([
      hasConsent(db, "claude.connector"),
      hasConsent(db, "claude.connector_changes"),
      hasConsent(db, "claude.connector_edits"),
      consentStatus(db),
    ]);
    setOn({ "claude.connector": connector, "claude.connector_changes": changesOn, "claude.connector_edits": editsOn });
    setSee(kinds);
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

  async function decide(scope: ConnectorScope | ConsentScope, granted: boolean) {
    await act(
      async () => {
        const id = await deviceId(db);
        await recordConsent(db, scope, granted, id);
        // Turning the connector off takes its changes with it.
        if (scope === "claude.connector" && !granted) {
          if (on?.["claude.connector_changes"]) await recordConsent(db, "claude.connector_changes", false, id);
          if (on?.["claude.connector_edits"]) await recordConsent(db, "claude.connector_edits", false, id);
        }
        // The server reads consents from the synced rows: they count once this device has synced.
        await onSync();
      },
      granted ? "Allowed. Your choice is kept with its date and synced." : "Not allowed any more. Your choice is kept with its date and synced.",
    );
  }

  // One card for Claude (the owner's ask, 29 Dec 2026): green once a Claude sign-in is live, and each one's Disconnect in it.
  const connected = !!on?.["claude.connector"] && grants.length > 0;
  return (
    <>
      <section className="card">
        <ConnHead
          name="Claude"
          tone={connected ? "good" : "info"}
          status={connected ? "Connected" : on?.["claude.connector"] ? "Not signed in yet" : "Off"}
          note="Through Claude's own apps, on your Claude plan"
        />
        <p className="muted small">
          Ask about your data, or tell it what you ate, in Claude itself (claude.ai, the Claude app). In Claude: Settings &gt; Connectors &gt; Add custom
          connector, with this address, then sign in with your Even email and passphrase.
        </p>
        <p>
          <code>{url}</code>
        </p>
        <div className="actions">
          <button
            type="button"
            className="secondary"
            onClick={() =>
              void shareText("Even connector", url).then((how) => setMsg({ kind: "ok", text: how === "copied" ? "Address copied." : "Address shared." }))
            }
          >
            Copy address
          </button>
        </div>
        {grants.length > 0 && <p className="muted small">While a sign-in is connected, Even's server can open your synced data to answer it.</p>}
        <GrantList
          grants={grants}
          onDisconnect={(g) => void act(() => api.revokeConnectorGrant(g.id), `${g.clientName} is disconnected. It has to sign in again to reach your data.`)}
        />

        {/* What Claude may see and what it may do, in Claude's own card (the owner's ask, 29 Dec 2026); it was split with Privacy and data. */}
        <h3>What Claude can see and do</h3>
        <p className="muted small">Claude reads nothing on its own: Even answers its questions with what you allow here. Change your mind any time.</p>
        {on && see && (
          <>
            <Switch
              checked={on["claude.connector"]}
              onChange={(v) => void decide("claude.connector", v)}
              label="Answer from your data"
              description={CONNECTOR_TEXT["claude.connector"]}
            />
            {ALL_SCOPES.map((s) => (
              <Switch
                key={s}
                checked={see[s]}
                onChange={(v) => void decide(s, v)}
                label={SCOPE_TITLE[s]}
                note={s === "claude.aggregates" ? "needed for any answer" : undefined}
                description={CONSENT_TEXT[s]}
              />
            ))}
            <Switch
              checked={on["claude.connector_changes"]}
              disabled={!on["claude.connector"]}
              onChange={(v) => void decide("claude.connector_changes", v)}
              label="Add entries"
              description={CONNECTOR_TEXT["claude.connector_changes"]}
            />
            <Switch
              checked={on["claude.connector_edits"]}
              disabled={!on["claude.connector"]}
              onChange={(v) => void decide("claude.connector_edits", v)}
              label="Change and delete entries"
              description={CONNECTOR_TEXT["claude.connector_edits"]}
            />
          </>
        )}
        <p className="muted small">
          {see && !see["claude.aggregates"] && "Questions and summaries are off, so it gets nothing yet. "}Everything it is sent is listed in Privacy and data,
          under Sent to Claude.
        </p>
        <MsgLine msg={msg} />
      </section>
    </>
  );
}
