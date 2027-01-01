-- 0021: a calorie reading can be removed (2.12). Same conventions as 0001 to 0020. Never put a semicolon inside a comment here.

-- A sync that ran before the watch had reached Garmin kept a stale total, and the next one a jump:
-- a vertical step in Today's burned line. The owner removes such a reading through the connector
-- (delete_calorie_readings). A soft delete, so it reaches every device, and updated_at so the newer
-- row wins there. Rows made before this have no updated_at: their version stays created_at.
ALTER TABLE energy_snapshots ADD COLUMN updated_at INTEGER;
ALTER TABLE energy_snapshots ADD COLUMN deleted_at INTEGER;
