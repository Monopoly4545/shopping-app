import { getCurrentUser } from "@/lib/auth/session";
import { subscribeToResync, subscribeToUser } from "@/lib/realtime/bus";
import type { RealtimeEvent } from "@/types/realtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000;

/**
 * Server-Sent Events stream for the signed-in customer.
 *
 * The browser keeps one EventSource open. Postgres LISTEN/NOTIFY tells this
 * route that something changed, and the route forwards a tiny event to every
 * device signed in to that account. Devices then re-read the real data from
 * the normal API, so Postgres remains the source of truth.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const encoder = new TextEncoder();
  let closed = false;
  let unsubscribe: () => void = () => undefined;
  let unsubscribeResync: () => void = () => undefined;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      cleanup = () => {
        if (closed) {
          return;
        }

        closed = true;
        unsubscribe();
        unsubscribeResync();

        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }

        request.signal.removeEventListener("abort", cleanup);

        // Do not close the controller here: when the request aborts, Next.js
        // is already tearing the response down, and closing it as well races
        // with that teardown. Releasing the subscription is enough.
      };

      const send = (chunk: string) => {
        if (closed) {
          return;
        }

        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      // Tell EventSource to retry quickly if the connection drops.
      send("retry: 3000\n\n");
      unsubscribe = subscribeToUser(user.id, (event: RealtimeEvent) => {
        send(
          `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
        );
      });

      unsubscribeResync = subscribeToResync(() => {
        send(`event: ready\ndata: ${JSON.stringify({ userId: user.id })}\n\n`);
      });

      heartbeat = setInterval(() => {
        // A comment line keeps proxies from closing an idle stream.
        send(`: keep-alive ${Date.now()}\n\n`);
      }, HEARTBEAT_MS);

      request.signal.addEventListener("abort", cleanup);

      if (request.signal.aborted) {
        cleanup();
      }
    },

    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-store, no-transform",
      Connection: "keep-alive",
      // Disable buffering in nginx-style reverse proxies.
      "X-Accel-Buffering": "no",
    },
  });
}
