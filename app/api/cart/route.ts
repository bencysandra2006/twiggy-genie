import { z } from 'zod';
import { addToCart, viewCart } from '@/lib/commerce';
import { handle, jsonBody, requireUser } from '@/lib/http';

export const GET = handle(async (req) => Response.json(await viewCart({ userId: (await requireUser(req)).id })));
export const POST = handle(async (req) => {
  const user = await requireUser(req);
  const input = z.object({ dish_id: z.string(), quantity: z.number().int(), mode: z.enum(['add', 'set']).optional(), replace_cart: z.boolean().optional() }).parse(await jsonBody(req));
  return Response.json(await addToCart({ userId: user.id }, input));
});
