import { listOrders } from '@/lib/commerce';
import { handle, requireUser } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// SSE that ends before the function timeout; EventSource reconnects by itself.
export const GET = handle(async (req) => {
  const userId = (await requireUser(req)).id;
  const enc = new TextEncoder();
  let stopped = false;
  const stream = new ReadableStream({
    async start(c) {
      try {
        for (let i = 0; i < 10 && !stopped && !req.signal.aborted; i++) {
          c.enqueue(enc.encode(`data: ${JSON.stringify(await listOrders({ userId }, 3))}\n\n`));
          await new Promise((r) => setTimeout(r, 5000));
        }
        c.close();
      } catch { /* client went away */ }
    },
    cancel() { stopped = true; },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform' } });
});
