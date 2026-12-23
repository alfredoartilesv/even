-- 0019: data for the 2.0 redesign. Same conventions as 0001 to 0018. Never put a semicolon inside a comment here.

-- Several shopping lists, each with a name. Items made before 2.0 have no list: the app shows
-- them as one list called Shopping, so nothing already on the list is lost.
CREATE TABLE shopping_lists (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL CHECK (trim(name) <> ''),
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  origin_device_id  TEXT NOT NULL
);
ALTER TABLE shopping_list_items ADD COLUMN list_id TEXT REFERENCES shopping_lists (id);
CREATE INDEX idx_shopping_list_items_list ON shopping_list_items (list_id) WHERE deleted_at IS NULL;

-- What was bought on a trip, copied from the ticked items at checkout. Trips logged before 2.0
-- keep only their total and item count.
CREATE TABLE shopping_trip_items (
  id                TEXT PRIMARY KEY,
  trip_id           TEXT NOT NULL REFERENCES shopping_trips (id),
  name              TEXT NOT NULL,
  quantity          REAL CHECK (quantity IS NULL OR quantity > 0),
  unit              TEXT,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  origin_device_id  TEXT NOT NULL
);
CREATE INDEX idx_shopping_trip_items_trip ON shopping_trip_items (trip_id) WHERE deleted_at IS NULL;

-- The owner's correction of a synced weigh-in. The synced row is never edited, since the next
-- sync writes it again: the correction is kept here and applied when weight is read.
-- value_kg NULL means the weigh-in was removed. One live correction per synced sample.
CREATE TABLE weight_corrections (
  id                TEXT PRIMARY KEY,
  source            TEXT NOT NULL,
  device            TEXT NOT NULL,
  metric            TEXT NOT NULL,
  external_id       TEXT NOT NULL,
  value_kg          REAL CHECK (value_kg IS NULL OR (value_kg >= 20 AND value_kg <= 400)),
  measured_at_ms    INTEGER,
  local_day         TEXT,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  origin_device_id  TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_weight_corrections_sample ON weight_corrections (source, device, metric, external_id) WHERE deleted_at IS NULL;

-- What Garmin said had been burned so far, at each sync, to draw the burned line through the
-- day. Kept, never overwritten: a day's total changes between syncs.
CREATE TABLE energy_snapshots (
  id                TEXT PRIMARY KEY,
  source            TEXT NOT NULL,
  local_day         TEXT NOT NULL,
  synced_at_ms      INTEGER NOT NULL,
  total_kcal        REAL,
  active_kcal       REAL,
  bmr_kcal          REAL,
  steps             REAL,
  created_at        INTEGER NOT NULL,
  origin_device_id  TEXT NOT NULL
);
CREATE INDEX idx_energy_snapshots_day ON energy_snapshots (local_day, synced_at_ms);

-- Cloud sync, one line per trigger as in 0016.
CREATE TRIGGER cloud_sync_shopping_lists_ins AFTER INSERT ON shopping_lists WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'shopping_lists' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'shopping_lists', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'shopping_lists' AND row_id = NEW.rowid); END;
CREATE TRIGGER cloud_sync_shopping_lists_upd AFTER UPDATE ON shopping_lists WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'shopping_lists' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'shopping_lists', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'shopping_lists' AND row_id = NEW.rowid); END;
CREATE TRIGGER cloud_sync_shopping_trip_items_ins AFTER INSERT ON shopping_trip_items WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'shopping_trip_items' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'shopping_trip_items', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'shopping_trip_items' AND row_id = NEW.rowid); END;
CREATE TRIGGER cloud_sync_shopping_trip_items_upd AFTER UPDATE ON shopping_trip_items WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'shopping_trip_items' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'shopping_trip_items', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'shopping_trip_items' AND row_id = NEW.rowid); END;
CREATE TRIGGER cloud_sync_weight_corrections_ins AFTER INSERT ON weight_corrections WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'weight_corrections' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'weight_corrections', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'weight_corrections' AND row_id = NEW.rowid); END;
CREATE TRIGGER cloud_sync_weight_corrections_upd AFTER UPDATE ON weight_corrections WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'weight_corrections' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'weight_corrections', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'weight_corrections' AND row_id = NEW.rowid); END;
CREATE TRIGGER cloud_sync_energy_snapshots_ins AFTER INSERT ON energy_snapshots WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'energy_snapshots' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'energy_snapshots', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'energy_snapshots' AND row_id = NEW.rowid); END;
CREATE TRIGGER cloud_sync_energy_snapshots_upd AFTER UPDATE ON energy_snapshots WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'energy_snapshots' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'energy_snapshots', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'energy_snapshots' AND row_id = NEW.rowid); END;
