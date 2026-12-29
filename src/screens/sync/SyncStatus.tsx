import { useEffect, useState } from "react";
import type { SqlDriver } from "../../db/driver";
import { Icon } from "../../ui/icons";
import { fmtTime, Sheet, Svg } from "../../ui/kit";
import type { LastSync } from "../../domain/sync/runSync";
import { ago, freshness, markNoticeSeen, seenNotice, syncNotice } from "../../domain/sync/reminder";
import { prepNotices, type PrepNotice } from "../../domain/mealprep/notices";
import { today } from "../../ui/common";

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
  const action = configured ? "Sync with Garmin now" : "Add your Garmin key in Settings, Connections";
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
export function NotificationBell({ db, status, configured, syncing, nowMs, onSync, onPrep }: Props & { db: SqlDriver | null; onPrep?: () => void }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  const [prep, setPrep] = useState<PrepNotice[]>([]);
  const notice = syncNotice(status, configured, nowMs);
  // Every notice listed now, as one key: the dot comes back when something new joins the list.
  const keys = [notice?.key, ...prep.map((p) => p.key)].filter(Boolean).join("|");
  const count = (notice ? 1 : 0) + prep.length;
  const fresh = keys !== "" && seen !== undefined && seen !== keys;

  useEffect(() => {
    // Portions about to go off (story S15), looked up again whenever the time moves on.
    if (db) void prepNotices(db, today()).then(setPrep, () => setPrep([]));
  }, [db, nowMs]);

  useEffect(() => {
    // The component gallery has no database: nothing is remembered there.
    if (!db) setSeen(null);
    else void seenNotice(db).then(setSeen, () => setSeen(null));
  }, [db]);

  const show = () => {
    if (keys && seen !== keys) {
      setSeen(keys);
      if (db) void markNoticeSeen(db, keys);
    }
    setOpen(true);
  };
  const label = fresh ? `Notifications, ${count} new` : "Notifications";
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
            {count}
          </span>
        )}
      </button>
      {open && (
        <Sheet title="Notifications" side onClose={() => setOpen(false)}>
          {(notice || prep.length > 0) && <h3 className="v-notice-group">Needs you</h3>}
          {prep.map((p) => (
            <div key={p.key} className="v-notice">
              <div style={{ fontSize: 16, fontWeight: 600 }}>
                {p.name} goes off {p.today ? "today" : "tomorrow"}
              </div>
              <div className="v-muted" style={{ marginTop: 4, fontSize: 14, lineHeight: 1.45 }}>
                {p.portions} {p.portions === 1 ? "portion" : "portions"} in the fridge. Eat {p.portions === 1 ? "it" : "them"} or freeze{" "}
                {p.portions === 1 ? "it" : "them"} {p.today ? "today" : "by tomorrow"}.
              </div>
              {onPrep && (
                <button
                  type="button"
                  className="v-btn v-small-btn"
                  style={{ marginTop: 12 }}
                  onClick={() => {
                    setOpen(false);
                    onPrep();
                  }}
                >
                  Open Meal prep
                </button>
              )}
            </div>
          ))}
          {notice ? (
            <>
              <div className="v-notice">
                <div style={{ fontSize: 16, fontWeight: 600 }}>{notice.title}</div>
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
                {configured && lastOk
                  ? `${prep.length ? "Nothing else." : "Nothing new."} Garmin synced at ${fmtTime(lastOk)}.`
                  : prep.length
                    ? "Nothing else."
                    : "Nothing new."}
              </p>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
