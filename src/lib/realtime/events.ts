import { pool } from "@/lib/db/db";
import type {
  RealtimeEvent,
  ServerEventType,
} from "@/types/realtime";

/**
 * Single Postgres notification channel. Every app process LISTENs on it and
 * fans notifications out to the SSE connections it owns.
 */
export const REALTIME_CHANNEL = "shopease_events";

/**
 * Publishes a change for one customer. Postgres is still the source of truth:
 * the payload only says *what* changed, and each device re-reads the data
 * through the normal API.
 *
 * Publishing is best-effort. A realtime failure must never fail the database
 * write that already succeeded.
 */
export async function publishUserEvent(
  userId: string,
  type: ServerEventType,
  extra: { orderId?: string } = {}
): Promise<void> {
  const event: RealtimeEvent = {
    type,
    userId,
    at: new Date().toISOString(),
    ...extra,
  };

  try {
    await pool.query("SELECT pg_notify($1, $2)", [
      REALTIME_CHANNEL,
      JSON.stringify(event),
    ]);
  } catch (error) {
    console.error("Realtime publish error:", error);
  }
}
