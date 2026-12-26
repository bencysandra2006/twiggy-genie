
import { z } from 'zod';
import { resetChat, runTurn } from '@/lib/agent';
import { handle, jsonBody, requireUser } from '@/lib/http';

export const maxDuration = 60;

const body = z.union([
  z.object({
    reset: z.literal(true),
  }),
  z.object({
    message: z.string().trim().min(1).max(1000),
    payment_method: z.enum(['COD', 'UPI']).optional(),
  }),
]);

export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const input = body.parse(await jsonBody(req));

  if ('reset' in input) {
    await resetChat(user.id);
    return Response.json({ ok: true });
  }

  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(c) {
      const send = (e: unknown) => {
        try {
          c.enqueue(
            enc.encode(JSON.stringify(e) + '\n')
          );
        } catch {
          // Client disconnected.
        }
      };

      try {
        await runTurn(
          user.id,
          input.message,
          send,
          undefined,
          input.payment_method ?? 'COD'
        );
      } catch (e) {
        console.error(e);
        send({
          type: 'text',
          delta: 'Sorry, the assistant is unavailable right now. Nothing was ordered.',
        });
      }

      c.close();
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'application/x-ndjson',
      'cache-control': 'no-store',
    },
  });
});
