import { uuidv7 } from "../src/core/uuidv7.js";
import type { BackupInfo } from "../src/core/syncWire.js";
import { AuthError } from "./accounts.js";
import type { Pg } from "./pg.js";
import type { Device } from "./store.js";

/** How many copies an account keeps: a new one past this removes the oldest. */
export const BACKUPS_KEPT = 5;

/**
 * Backups in the account (2.0). Each one is the encrypted backup file exactly as the phone made
 * it: the password never reaches the server, so it holds nothing it can read.
 */
export function backupStore(pg: Pg) {
  return {
    async put(device: Device, blob: string, nowMs = Date.now()): Promise<BackupInfo> {
      const id = uuidv7(nowMs);
      await pg.tx(async (q) => {
        await q.query("INSERT INTO backups (id, owner_id, device_id, created_at, bytes, blob) VALUES ($1, $2, $3, $4, $5, $6)", [
          id,
          device.ownerId,
          device.id,
          nowMs,
          blob.length,
          blob,
        ]);
        await q.query(
          `DELETE FROM backups WHERE owner_id = $1 AND id NOT IN (
             SELECT id FROM backups WHERE owner_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2)`,
          [device.ownerId, BACKUPS_KEPT],
        );
      });
      return { id, createdAt: nowMs, bytes: blob.length, deviceId: device.id };
    },

    async list(ownerId: string): Promise<BackupInfo[]> {
      const rows = await pg.query<{ id: string; created_at: number; bytes: number; device_id: string }>(
        "SELECT id, created_at, bytes, device_id FROM backups WHERE owner_id = $1 ORDER BY created_at DESC, id DESC",
        [ownerId],
      );
      return rows.map((r) => ({ id: r.id, createdAt: Number(r.created_at), bytes: Number(r.bytes), deviceId: r.device_id }));
    },

    async get(ownerId: string, id: string): Promise<string> {
      const [r] = await pg.query<{ blob: string }>("SELECT blob FROM backups WHERE owner_id = $1 AND id = $2", [ownerId, id]);
      if (!r) throw new AuthError(404, "No such backup in this account");
      return r.blob;
    },

    async remove(ownerId: string, id: string): Promise<void> {
      await pg.query("DELETE FROM backups WHERE owner_id = $1 AND id = $2", [ownerId, id]);
    },
  };
}

export type BackupStore = ReturnType<typeof backupStore>;
