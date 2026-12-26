
import { eq } from 'drizzle-orm';
import { getDb, restaurants } from '@/lib/db';
import { getMenu } from '@/lib/commerce';
import { handle, requireUser } from '@/lib/http';

export const GET = handle(async (req, { params }) => {
  const user = await requireUser(req);
  const restaurantId = (await params).id;

  const menu = await getMenu({ userId: user.id }, restaurantId);

  const db = await getDb();
  const [restaurant] = await db
    .select({ description: restaurants.description })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  return Response.json({
    ...menu,
    restaurant: {
      ...menu.restaurant,
      description: restaurant?.description ?? null,
    },
  });
});
