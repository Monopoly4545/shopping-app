"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { AUTH_CHANGE_EVENT, getCachedAuthUser } from "@/lib/auth/client";
import {
  SERVER_EVENT_TYPES,
  type RealtimeEvent,
  type RealtimeEventType,
} from "@/types/realtime";

type Handler = (event: RealtimeEvent) => void;

interface RealtimeContextValue {
  /**
   * Registers a handler for one event type. Returns an unsubscribe function.
   * Handlers are stable across reconnects, so providers can subscribe once.
   */
  subscribe: (type: RealtimeEventType, handler: Handler) => () => void;
  /** True while the EventSource stream is open. */
  connected: boolean;
  /** True when a signed-in customer is being synced (guests are not). */
  enabled: boolean;
}

const RealtimeContext = createContext<RealtimeContextValue | undefined>(
  undefined
);

/**
 * Keeps one EventSource open for the signed-in customer and fans events out
 * to the cart, favorites and order components.
 *
 * Guests are not connected: their data only exists in this browser, so there
 * is nothing to sync across devices.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const handlersRef = useRef(
    new Map<RealtimeEventType, Set<Handler>>()
  );
  const [connected, setConnected] = useState(false);
  const [enabled, setEnabled] = useState(false);

  const dispatch = useCallback((event: RealtimeEvent) => {
    const handlers = handlersRef.current.get(event.type);

    if (!handlers) {
      return;
    }

    for (const handler of handlers) {
      try {
        handler(event);
      } catch (error) {
        console.error("Realtime handler error:", error);
      }
    }
  }, []);

  const subscribe = useCallback(
    (type: RealtimeEventType, handler: Handler) => {
      const handlers = handlersRef.current;
      let group = handlers.get(type);

      if (!group) {
        group = new Set<Handler>();
        handlers.set(type, group);
      }

      group.add(handler);

      return () => {
        group.delete(handler);

        if (group.size === 0) {
          handlers.delete(type);
        }
      };
    },
    []
  );

  useEffect(() => {
    let source: EventSource | null = null;
    let cancelled = false;
    // Guards against an older /api/auth/me request finishing after a newer
    // one (for example when the customer signs in while it is in flight).
    let generation = 0;

    const closeSource = () => {
      source?.close();
      source = null;
      setConnected(false);
    };

    async function start() {
      const run = ++generation;
      closeSource();

      if (cancelled) {
        return;
      }

      let user = getCachedAuthUser();

      if (user === undefined) {
        try {
          const response = await fetch("/api/auth/me", {
            cache: "no-store",
          });
          const data = response.ok ? await response.json() : { user: null };
          user = data.user ?? null;
        } catch {
          user = null;
        }
      }

      if (cancelled || run !== generation) {
        return;
      }

      setEnabled(Boolean(user));

      if (cancelled || run !== generation || !user) {
        return;
      }

      const userId = user.id;
      const eventSource = new EventSource("/api/events");

      if (cancelled || run !== generation) {
        eventSource.close();
        return;
      }

      source = eventSource;

      eventSource.addEventListener("ready", () => {
        if (cancelled || source !== eventSource) {
          return;
        }

        setConnected(true);

        dispatch({
          type: "sync",
          userId,
          at: new Date().toISOString(),
        });
      });

      for (const type of SERVER_EVENT_TYPES) {
        eventSource.addEventListener(type, (event) => {
          if (cancelled || source !== eventSource) {
            return;
          }

          try {
            const payload = JSON.parse(
              (event as MessageEvent<string>).data
            ) as RealtimeEvent;
            if (payload.userId === userId && payload.type === type) {
              dispatch(payload);
            }
          } catch (error) {
            console.error("Realtime event parse error:", error);
          }
        });
      }

      eventSource.onerror = () => {
        if (source === eventSource) {
          // EventSource reconnects on its own; "ready" will fire again.
          setConnected(false);
        }
      };
    }

    const handleAuthChange = () => {
      void start();
    };

    const handleVisibility = () => {
      if (document.visibilityState !== "visible") {
        return;
      }

      if (!source || source.readyState === EventSource.CLOSED) {
        void start();
      }
    };

    void start();

    window.addEventListener(AUTH_CHANGE_EVENT, handleAuthChange);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      window.removeEventListener(AUTH_CHANGE_EVENT, handleAuthChange);
      document.removeEventListener("visibilitychange", handleVisibility);
      closeSource();
    };
  }, [dispatch]);

  return (
    <RealtimeContext.Provider value={{ subscribe, connected, enabled }}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  const context = useContext(RealtimeContext);

  if (!context) {
    throw new Error("useRealtime must be used inside RealtimeProvider");
  }

  return context;
}
