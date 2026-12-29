import type { SqlDriver } from "../../db/driver.js";
import { uuidv7 } from "../../core/uuidv7.js";
import type { DataClass, DisclosedClass } from "./consent.js";

export interface Disclosure {
  id: string;
  conversationId: string | null;
  messageId: string | null;
  sentAtMs: number;
  toolName: string | null;
  dataClass: DisclosedClass;
  summary: string;
  bytes: number;
}

/**
 * One thing sent to Claude, for the "what was sent" panel: by the health connector
 * (server/healthMcp.ts), or by the Coach chat before 2.0. `bytes` is the payload's size unless given (a photo's own size).
 */
export async function recordDisclosure(
  db: SqlDriver,
  deviceId: string,
  d: {
    conversationId: string | null;
    messageId: string | null;
    at: number;
    toolName: string | null;
    dataClass: DataClass;
    summary: string;
    payload: string;
    bytes?: number;
  },
): Promise<void> {
  await db.run(
    `INSERT INTO ai_disclosures
       (id, conversation_id, message_id, sent_at_ms, tool_name, data_class, summary, payload_json, bytes,
        created_at, updated_at, origin_device_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [uuidv7(d.at), d.conversationId, d.messageId, d.at, d.toolName, d.dataClass, d.summary, d.payload, d.bytes ?? utf8Bytes(d.payload), d.at, d.at, deviceId],
  );
}

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

/** For the "what was sent to Claude" panel. Payloads stay in the table; fetch one by id if shown. */
export async function listDisclosures(db: SqlDriver, conversationId?: string): Promise<Disclosure[]> {
  const rows = await db.all<{
    id: string;
    conversation_id: string | null;
    message_id: string | null;
    sent_at_ms: number;
    tool_name: string | null;
    data_class: Disclosure["dataClass"];
    summary: string;
    bytes: number;
  }>(
    `SELECT id, conversation_id, message_id, sent_at_ms, tool_name, data_class, summary, bytes FROM ai_disclosures
     WHERE deleted_at IS NULL ${conversationId ? "AND conversation_id = ?" : ""}
     ORDER BY sent_at_ms DESC, id DESC`,
    conversationId ? [conversationId] : [],
  );
  return rows.map((r) => ({
    id: r.id,
    conversationId: r.conversation_id,
    messageId: r.message_id,
    sentAtMs: r.sent_at_ms,
    toolName: r.tool_name,
    dataClass: r.data_class,
    summary: r.summary,
    bytes: r.bytes,
  }));
}
