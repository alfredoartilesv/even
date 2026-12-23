-- Backups kept in the Even account (2.0). The phone encrypts the whole file with the owner's
-- backup password before sending it (src/domain/backup/backup.ts), so the server stores bytes it
-- cannot open. The newest few per account are kept (server/backups.ts), and they count in the quota.
CREATE TABLE backups (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL,
  device_id   TEXT NOT NULL REFERENCES devices (id),
  created_at  BIGINT NOT NULL,
  bytes       INTEGER NOT NULL,
  blob        TEXT NOT NULL
);
CREATE INDEX idx_backups_owner ON backups (owner_id, created_at);
