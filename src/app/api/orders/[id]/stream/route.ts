import { getUserFromRequest, unauthorizedResponse } from "@/lib/auth";
import { handleApiError } from "@/lib/http";
import { trackOrder } from "@/services/orders";

export const dynamic = "force-dynamic";

/**
 * Server-Sent Events (SSE) live order tracking endpoint (G3).
 * Streams simulated status updates until DELIVERED / CANCELLED or client disconnect.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return unauthorizedResponse();

    const { id } = await context.params;
    // Validate ownership & existence before opening the stream.
    const initial = await trackOrder(user, id);

    const encoder = new TextEncoder();
    let timer: ReturnType<typeof setInterval> | null = null;
    let lastStatus = "";

    const stream = new ReadableStream({
      async start(controller) {
        const send = (payload: unknown) => {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
          );
        };

        lastStatus = initial.status;
        send(initial);

        if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
          controller.close();
          return;
        }

        const startedAt = Date.now();
        timer = setInterval(async () => {
          try {
            // Stop cleanly after 3 minutes to keep serverless execution bounded.
            if (Date.now() - startedAt > 180_000) {
              if (timer) clearInterval(timer);
              controller.close();
              return;
            }

            const latest = await trackOrder(user, id);
            if (latest.status !== lastStatus) {
              lastStatus = latest.status;
              send(latest);
            }

            if (latest.status === "DELIVERED" || latest.status === "CANCELLED") {
              if (timer) clearInterval(timer);
              controller.close();
            }
          } catch {
            if (timer) clearInterval(timer);
            controller.close();
          }
        }, 3000);

        req.signal.addEventListener("abort", () => {
          if (timer) clearInterval(timer);
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        });
      },
      cancel() {
        if (timer) clearInterval(timer);
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return handleApiError(err, "GET /api/orders/[id]/stream");
  }
}

