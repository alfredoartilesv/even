import { useCallback, useEffect, useState } from "react";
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
import { failed, MsgLine, type Msg } from "../../ui/common";
import { Switch } from "../../ui/controls";

const SCOPE_TITLE: Record<ConsentScope, string> = {
  "claude.aggregates": "Summaries",
  "claude.raw_series": "Detailed records",
  "claude.notes": "Your notes",
};

/**
 * What Claude may see and do, in Privacy and data (the owner's ask, 29 Dec 2026); Connections keeps
 * the connector's address and sign-ins. Each choice is recorded with its date and synced, as the
 * server reads the consents from the synced rows.
 */
export function ClaudePermissions({ db, onSync }: { db: SqlDriver; onSync: () => Promise<void> }) {
  const [on, setOn] = useState<Record<ConnectorScope, boolean> | null>(null);
  const [see, setSee] = useState<Record<ConsentScope, boolean> | null>(null);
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
  }, [db]);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(scope: ConnectorScope | ConsentScope, granted: boolean) {
    setMsg(null);
    try {
      const id = await deviceId(db);
      await recordConsent(db, scope, granted, id);
      // Turning the connector off takes its changes with it.
      if (scope === "claude.connector" && !granted) {
        if (on?.["claude.connector_changes"]) await recordConsent(db, "claude.connector_changes", false, id);
        if (on?.["claude.connector_edits"]) await recordConsent(db, "claude.connector_edits", false, id);
      }
      await load();
      await onSync();
      setMsg({ kind: "ok", text: granted ? "Allowed." : "Not allowed any more." });
    } catch (err) {
      setMsg(failed(err, "settings.connector"));
    }
  }

  if (!on || !see) return null;
  return (
    <section className="card" aria-label="Claude">
      <h2>Claude</h2>
      <Switch
        checked={on["claude.connector"]}
        onChange={(v) => void decide("claude.connector", v)}
        label="Answer from your data"
        description={CONNECTOR_TEXT["claude.connector"]}
      />
      {ALL_SCOPES.map((s) => (
        <Switch key={s} checked={see[s]} onChange={(v) => void decide(s, v)} label={SCOPE_TITLE[s]} description={CONSENT_TEXT[s]} />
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
      <MsgLine msg={msg} />
    </section>
  );
}
