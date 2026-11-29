/**
 * Events the server broadcasts to a signed-in customer's other devices.
 *
 * Keep this file free of server-only imports: it is shared with client
 * components and the EventSource provider.
 */
export const SERVER_EVENT_TYPES = [
  "account.updated",
  "cart.updated",
  "favorites.updated",
  "orders.updated",
  "order.updated",
] as const;

export type ServerEventType = (typeof SERVER_EVENT_TYPES)[number];

/**
 * "sync" is generated locally by the browser whenever the stream (re)connects.
 * It tells the UI to re-read the database because it may have missed events
 * while the connection was down.
 */
export type RealtimeEventType = ServerEventType | "sync";

export interface RealtimeEvent {
  type: RealtimeEventType;
  userId: string;
  orderId?: string;
  at: string;
}
