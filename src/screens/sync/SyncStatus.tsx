import { useEffect, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import { Icon } from "../../ui/icons";
import { fmtTime, Sheet, Svg } from "../../ui/kit";
import type { LastSync } from "../../domain/sync/runSync";
import { ago, freshness, markNoticeSeen, seenNotice, syncNotice } from "../../domain/sync/reminder";

interface Props {
  status: LastSync | null;
  configured: boolean;
  syncing: boolean;
  nowMs: number;
  onSync: () => void;
}

/**
 * Header sync button: the sync symbol alone, without a frame, so the header keeps room for the
 * greeting (the owner preferred it to the board's pill). What it would say ("Synced 5 min ago") is
 * its tooltip and screen-reader label; it spins while syncing and turns amber when the last sync is
 * old or failed. Without a Garmin key it opens You > Connections (onSetup) instead of sitting there disabled.
 */
export function SyncButton({ status, configured, syncing, nowMs, onSync, onSetup }: Props & { onSetup: () => void }) {
  const f = freshness(status?.lastOkMs ?? null, nowMs);
  const label = !configured ? "Set up Garmin sync" : syncing ? "Syncing…" : f.state === "never" ? "Not synced yet" : `Synced ${ago(f.ageMs)}`;
  const action = configured ? "Sync with Garmin now" : "Add your Garmin key in You, Connections";
  const stale = configured && (f.state === "stale" || status?.status === "error");
  return (
    <button
      type="button"
      className={`sync-button icon-button${stale ? " stale" : ""}`}
      onClick={configured ? onSync : onSetup}
      disabled={syncing}
      title={`${label}. ${action}`}
      aria-label={`${label}. ${action}`}
    >
      <span className={syncing ? "spin" : ""}>
        <Icon name="sync" size={28} />
      </span>
    </button>
  );
}

/**
 * Today's bell (the owner's choice, 14 Nov 2026, in place of the banner over every page): a dot in
 * the accent color when there is a notice not yet seen (the last Garmin sync failed, or none for
 * 3 days); a tap opens the list with Try again, and marks it seen until the next one. The notice
 * stays listed until a sync works.
 */
export function NotificationBell({ db, status, configured, syncing, nowMs, onSync }: Props & { db: SqlDriver | null }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  const notice = syncNotice(status, configured, nowMs);
  const fresh = notice !== null && seen !== undefined && seen !== notice.key;

  useEffect(() => {
    // The component gallery has no database: nothing is remembered there.
    if (!db) setSeen(null);
    else void seenNotice(db).then(setSeen, () => setSeen(null));
  }, [db]);

  const show = () => {
    if (notice && seen !== notice.key) {
      setSeen(notice.key);
      if (db) void markNoticeSeen(db, notice.key);
    }
    setOpen(true);
  };
  const label = fresh ? "Notifications, 1 new" : "Notifications";
  const lastOk = status?.lastOkMs ?? null;
  // As the canvas's bell (board MainBell): a sheet from the bottom, one item per notice with what
  // happened, how old the data is and the action; else when Garmin last synced. On a computer it is
  // a panel at the side, what needs you first (notifications A, web canvas 24 Dec 2026).
  return (
    <>
      <button type="button" className="v-icon-btn" style={{ position: "relative" }} aria-label={label} title={label} aria-haspopup="dialog" onClick={show}>
        {Svg.bell}
        {fresh && (
          <span className="v-badge" aria-hidden>
            1
          </span>
        )}
      </button>
      {open && (
        <Sheet title="Notifications" side onClose={() => setOpen(false)}>
          {notice ? (
            <>
              <h3 className="v-notice-group">Needs you</h3>
              <div className="v-notice">
                <div style={{ fontSize: 16, fontWeight: 600 }}>{notice.failed ? "Garmin did not sync" : notice.title}</div>
                <div className="v-muted" style={{ marginTop: 4, fontSize: 14, lineHeight: 1.45 }}>
                  {notice.detail ? `${notice.detail} ` : ""}
                  {lastOk ? `Last data: ${fmtTime(lastOk)}.` : `${ago(Math.max(0, nowMs - notice.atMs))}.`}
                </div>
                <button type="button" className="v-btn v-small-btn" style={{ marginTop: 12 }} onClick={onSync} disabled={syncing}>
                  {syncing ? "Syncing…" : notice.failed ? "Try again" : "Sync now"}
                </button>
              </div>
            </>
          ) : (
            <>
              <h3 className="v-notice-group">Good to know</h3>
              <p className="v-notice v-muted" style={{ fontSize: 15 }}>
                {configured && lastOk ? `Nothing new. Garmin synced at ${fmtTime(lastOk)}.` : "Nothing new."}
              </p>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
