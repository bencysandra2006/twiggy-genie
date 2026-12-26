import { z } from 'zod';
import { searchRestaurants } from '@/lib/commerce';
import { handle, requireUser } from '@/lib/http';

const n = z.coerce.number().positive().optional();
const bool = z.enum(['true', 'false']).transform((v) => v === 'true').optional();
const query = z.object({ query: z.string().optional(), cuisine: z.string().optional(), veg: bool, min_price: n, max_price: n, min_rating: n, max_eta_minutes: n, open_only: bool, limit: n });

export const GET = handle(async (req) => {
  const user = await requireUser(req);
  return Response.json(await searchRestaurants({ userId: user.id }, query.parse(Object.fromEntries(new URL(req.url).searchParams))));
});
