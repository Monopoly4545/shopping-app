import { EventEmitter } from "node:events";

import { Client } from "pg";

import { pgClientConfig } from "@/lib/db/db";
import { REALTIME_CHANNEL } from "@/lib/realtime/events";
import type { RealtimeEvent } from "@/types/realtime";

type Listener = (event: RealtimeEvent) => void;

interface RealtimeBus {
  emitter: EventEmitter;
  client: Client | null;
  connecting: Promise<void> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  retryDelay: number;
  subscribers: number;
  stopped: boolean;
  listening: boolean;
  resyncListeners: Set<() => void>;
}

const globalForRealtime = globalThis as typeof globalThis & {
  shopeaseRealtimeBus?: RealtimeBus;
};

function createBus(): RealtimeBus {
  return {
    emitter: new EventEmitter(),
    client: null,
    connecting: null,
    retryTimer: null,
    retryDelay: 1_000,
    subscribers: 0,
    stopped: true,
    listening: false,
    resyncListeners: new Set(),
  };
}

// Survive dev HMR and share one LISTEN connection per server process.
const bus = globalForRealtime.shopeaseRealtimeBus ?? createBus();
globalForRealtime.shopeaseRealtimeBus = bus;

// A hot reload can reuse a bus created by an older version of this module.
bus.resyncListeners ??= new Set();
bus.listening ??= false;

bus.emitter.setMaxListeners(0);

function channelFor(userId: string): string {
  return `user:${userId}`;
}

/**
 * Closes a client without letting a late socket error escape as an unhandled
 * EventEmitter "error".
 */
async function endClient(client: Client): Promise<void> {
  client.removeAllListeners();
  client.on("error", () => undefined);
  await client.end().catch(() => undefined);
}

function scheduleReconnect(): void {
  if (bus.stopped || bus.retryTimer) {
    return;
  }

  const delay = bus.retryDelay;
  bus.retryDelay = Math.min(30_000, bus.retryDelay * 2);

  bus.retryTimer = setTimeout(() => {
    bus.retryTimer = null;
    void connect();
  }, delay);

  // Do not keep the Node process alive just to retry the listener.
  bus.retryTimer.unref?.();
}

async function dropClient(client: Client): Promise<void> {
  if (bus.client !== client) {
    return;
  }

  bus.client = null;
  bus.listening = false;
  await endClient(client);
  scheduleReconnect();
}

async function connect(): Promise<void> {
  if (bus.client || bus.connecting || bus.stopped) {
    return;
  }

  const client = new Client({ ...pgClientConfig, connectionTimeoutMillis: 5_000 });
  bus.client = client;

  client.on("error", (error) => {
    console.error("Realtime listener error:", error);
    if (bus.listening) void dropClient(client);
  });

  client.on("end", () => {
    if (bus.listening) void dropClient(client);
  });

  const attempt = (async () => {
    try {
      await client.connect();
      await client.query(`LISTEN ${REALTIME_CHANNEL}`);
    } catch (error) {
      console.error("Realtime listener connection error:", error);
      bus.client = null;
      await endClient(client);
      scheduleReconnect();
      return;
    }

    // The last subscriber may have left while we were connecting.
    if (bus.stopped) {
      bus.client = null;
      await endClient(client);
      return;
    }

    bus.retryDelay = 1_000;

    bus.listening = true;

    client.on("notification", (message) => {
      if (message.channel !== REALTIME_CHANNEL || !message.payload) {
        return;
      }

      try {
        const event = JSON.parse(message.payload) as RealtimeEvent;

        if (
          typeof event.userId === "string" &&
          typeof event.type === "string"
        ) {
          bus.emitter.emit(channelFor(event.userId), event);
        }
      } catch (error) {
        console.error("Realtime payload error:", error);
      }
    });

    for (const listener of bus.resyncListeners) {
      listener();
    }
  })();

  bus.connecting = attempt.finally(() => {
    bus.connecting = null;
    if (!bus.client) scheduleReconnect();
  });

  await bus.connecting;
}

/**
 * Subscribes one SSE connection to a customer's events. The first subscriber
 * starts the shared Postgres LISTEN connection; the last one releases it.
 */
export function subscribeToUser(
  userId: string,
  listener: Listener
): () => void {
  const channel = channelFor(userId);

  bus.subscribers += 1;
  bus.stopped = false;
  bus.emitter.on(channel, listener);
  void connect();

  let active = true;

  return () => {
    if (!active) {
      return;
    }

    active = false;
    bus.emitter.off(channel, listener);
    bus.subscribers = Math.max(0, bus.subscribers - 1);

    if (bus.subscribers === 0) {
      bus.stopped = true;

      if (bus.retryTimer) {
        clearTimeout(bus.retryTimer);
        bus.retryTimer = null;
      }

      if (bus.client && !bus.connecting) {
        void dropClient(bus.client);
      }
    }
  };
}

/**
 * Notifies streams when LISTEN is ready, including after a database reconnect.
 */
export function subscribeToResync(listener: () => void): () => void {
  bus.resyncListeners.add(listener);
  if (bus.listening) listener();

  return () => {
    bus.resyncListeners.delete(listener);
  };
}
