"use client";

import { useRealtime } from "@/context/RealtimeContext";

/**
 * Small "Live" indicator so customers can see that their cart, favorites and
 * orders are syncing with their other devices.
 */
export default function LiveSyncBadge() {
  const { connected, enabled } = useRealtime();

  if (!enabled) {
    return null;
  }

  return (
    <span
      title={
        connected
          ? "Changes from your other devices appear here automatically."
          : "Reconnecting to live sync…"
      }
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
        connected
          ? "bg-emerald-50 text-emerald-700"
          : "bg-amber-50 text-amber-700"
      }`}
    >
      <span
        className={`h-2 w-2 rounded-full ${
          connected ? "bg-emerald-500" : "animate-pulse bg-amber-500"
        }`}
      />
      {connected ? "Live sync" : "Reconnecting"}
    </span>
  );
}
