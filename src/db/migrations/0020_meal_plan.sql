-- 0020: the five-day meal prep plan (2.0). Same conventions as 0001 to 0019. Never put a semicolon inside a comment here.

-- What the owner changed in the plan, one row per meal: a portion put on it by hand (dragged or
-- picked), or the meal left free. Meals without a row are filled by the planner, the portion
-- that spoils first going first. The id is the day and the meal, so two phones that change the
-- same meal end with one row, the newer one.
CREATE TABLE meal_plan_slots (
  id                TEXT PRIMARY KEY,
  local_day         TEXT NOT NULL,
  meal              TEXT NOT NULL CHECK (meal IN ('lunch','dinner')),
  state             TEXT NOT NULL CHECK (state IN ('pinned','free')),
  batch_id          TEXT REFERENCES meal_prep_batches (id),
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  origin_device_id  TEXT NOT NULL,
  CHECK (state = 'free' OR batch_id IS NOT NULL)
);
CREATE INDEX idx_meal_plan_slots_day ON meal_plan_slots (local_day) WHERE deleted_at IS NULL;

-- Cloud sync, one line per trigger as in 0016.
CREATE TRIGGER cloud_sync_meal_plan_slots_ins AFTER INSERT ON meal_plan_slots WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'meal_plan_slots' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'meal_plan_slots', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'meal_plan_slots' AND row_id = NEW.rowid); END;
CREATE TRIGGER cloud_sync_meal_plan_slots_upd AFTER UPDATE ON meal_plan_slots WHEN NOT EXISTS (SELECT 1 FROM cloud_sync_pulling) BEGIN UPDATE cloud_sync_outbox SET stamp = (SELECT MAX(stamp) + 1 FROM cloud_sync_outbox) WHERE tbl = 'meal_plan_slots' AND row_id = NEW.rowid; INSERT INTO cloud_sync_outbox (tbl, row_id, stamp) SELECT 'meal_plan_slots', NEW.rowid, (SELECT COALESCE(MAX(stamp), 0) + 1 FROM cloud_sync_outbox) WHERE NOT EXISTS (SELECT 1 FROM cloud_sync_outbox WHERE tbl = 'meal_plan_slots' AND row_id = NEW.rowid); END;
