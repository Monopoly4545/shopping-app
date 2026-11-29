"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { useRealtime } from "@/context/RealtimeContext";
import {
  SERVER_EVENT_TYPES,
  type RealtimeEventType,
} from "@/types/realtime";

/**
 * Refreshes a server-rendered page when another device changes one of the
 * watched resources. Multiple events in a short burst collapse into one
 * refresh.
 */
export default function LiveRefresh({
  events,
}: {
  events: readonly RealtimeEventType[];
}) {
  const router = useRouter();
  const { subscribe } = useRealtime();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A primitive key keeps the subscription effect stable even though callers
  // pass a fresh array literal on every render.
  const eventKey = events.join("|");

  useEffect(() => {
    const watched = new Set(eventKey.split("|"));

    const scheduleRefresh = () => {
      if (timerRef.current) {
        return;
      }

      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        router.refresh();
      }, 300);
    };

    const types: RealtimeEventType[] = [...SERVER_EVENT_TYPES, "sync"];
    const unsubscribers = types.map((type) =>
      subscribe(type, (event) => {
        if (watched.has(event.type)) {
          scheduleRefresh();
        }
      })
    );

    return () => {
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }

      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [eventKey, router, subscribe]);

  return null;
}
