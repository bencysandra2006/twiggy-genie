import { z } from 'zod';
import { cancelOrder, listOrders, placeOrder, previewOrder } from '@/lib/commerce';
import { handle, jsonBody, requireUser } from '@/lib/http';

const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('preview') }),
  z.object({ action: z.literal('place'), confirmation_id: z.string() }),
  z.object({ action: z.literal('cancel'), order_id: z.string() }),
]);
export const GET = handle(async (req) => Response.json(await listOrders({ userId: (await requireUser(req)).id }, 10)));
export const POST = handle(async (req) => {
  const ctx = { userId: (await requireUser(req)).id };
  const b = body.parse(await jsonBody(req));
  return Response.json(b.action === 'preview' ? await previewOrder(ctx) : b.action === 'place' ? await placeOrder(ctx, b.confirmation_id) : await cancelOrder(ctx, b.order_id));
});
