
// The only place that reads or writes commerce data. REST, MCP and the agent all go through here.
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { getDb, users, restaurants, dishes, carts, cartItems, confirmations, orders } from './db';
import { sha, type User } from './auth';
import { AppError, LARGE_ORDER, blockReason, clock, distanceKm, isOpen, travelMinutes, type Restrictions } from './domain';
import type { PaymentMethod } from './db';

type Restaurant = typeof restaurants.$inferSelect;
export type Ctx = {
  userId: string;
  extra?: Restrictions;
  paymentMethod?: PaymentMethod;
};

const CONFIRM_TTL_MS = 5 * 60_000;

async function load(db: any, ctx: Ctx) {
  const [user] = (await db.select().from(users).where(eq(users.id, ctx.userId))) as User[];
  if (!user) throw new AppError('NO_USER', 'Unknown user', 401);

  const limits: Restrictions = {
    diets: [...new Set([user.diet, ...(ctx.extra?.diets ?? [])])],
    allergens: [...new Set([...user.allergens, ...(ctx.extra?.allergens ?? [])])],
  };

  return { user, limits };
}

const travel = (u: User, r: Restaurant) =>
  travelMinutes(distanceKm(u.lat, u.lng, r.lat, r.lng));

const publicRestaurant = (u: User, r: Restaurant) => ({
  restaurant_id: r.id,
  name: r.name,
  city: r.city,
  cuisine: r.cuisine,
  rating: r.rating,
  open: isOpen(r, clock()),
  travel_minutes: travel(u, r),
});

const publicDish = (d: typeof dishes.$inferSelect) => ({
  dish_id: d.id,
  name: d.name,
  price: d.price,
  veg_type: d.vegType,
  jain_friendly: d.jainFriendly,
  spice_level: d.spiceLevel,
  allergens: d.allergens,
  prep_minutes: d.prepMinutes,
  rating: d.rating,
});

export type SearchInput = {
  query?: string;
  cuisine?: string;
  veg?: boolean;
  min_price?: number;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  open_only?: boolean;
  limit?: number;
};

export async function searchRestaurants(ctx: Ctx, f: SearchInput) {
  const db = await getDb();
  const { user, limits } = await load(db, ctx);

  const rs = (await db.select().from(restaurants).where(eq(restaurants.city, user.city))) as Restaurant[];
  const ds = (await db.select().from(dishes).where(inArray(dishes.restaurantId, rs.map((r) => r.id)))) as (typeof dishes.$inferSelect)[];

  const words = (f.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);

  const results = rs.flatMap((r) => {
    const info = publicRestaurant(user, r);

    if ((f.open_only ?? true) && !info.open) return [];
    if (f.cuisine && !r.cuisine.toLowerCase().includes(f.cuisine.toLowerCase())) return [];
    if (f.min_rating && r.rating < f.min_rating) return [];

    const matches = ds.filter((d) =>
      d.restaurantId === r.id &&
      !blockReason(d, limits) &&
      words.every((w) => `${d.name} ${r.name} ${r.cuisine}`.toLowerCase().includes(w)) &&
      (!f.veg || d.vegType === 'veg') &&
      d.price >= (f.min_price ?? 0) &&
      d.price <= (f.max_price ?? Infinity) &&
      d.spiceLevel >= (f.min_spice ?? 1) &&
      d.spiceLevel <= (f.max_spice ?? 5) &&
      d.prepMinutes + info.travel_minutes <= (f.max_eta_minutes ?? Infinity),
    ).sort((a, b) => b.rating - a.rating);

    if (!matches.length) return [];

    return [{
      ...info,
      eta_minutes: Math.min(...matches.map((d) => d.prepMinutes)) + info.travel_minutes,
      dishes: matches.slice(0, 4).map(publicDish),
    }];
  }).sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes);

  return {
    city: user.city,
    total_matches: results.length,
    restaurants: results.slice(0, f.limit ?? 6),
  };
}

async function findRestaurant(db: any, id: string): Promise<Restaurant> {
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, id));

  if (!r) {
    throw new AppError('NOT_FOUND', `No restaurant with id ${id}. Use search_restaurants.`, 404);
  }

  return r;
}

export async function getMenu(ctx: Ctx, restaurantId: string) {
  const db = await getDb();
  const { user, limits } = await load(db, ctx);
  const r = await findRestaurant(db, restaurantId);

  const ds = (await db.select().from(dishes)
    .where(eq(dishes.restaurantId, r.id))
    .orderBy(dishes.id)) as (typeof dishes.$inferSelect)[];

  return {
    restaurant: publicRestaurant(user, r),
    dishes: ds.filter((d) => !blockReason(d, limits)).map(publicDish),
    blocked: ds.flatMap((d) => {
      const reason = blockReason(d, limits);
      return reason ? [{ dish_id: d.id, name: d.name, reason }] : [];
    }),
  };
}

async function lines(db: any, userId: string) {
  return (await db.select({
    d: dishes,
    quantity: cartItems.quantity,
  })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(eq(cartItems.userId, userId))
    .orderBy(dishes.id)) as {
      d: typeof dishes.$inferSelect;
      quantity: number;
    }[];
}

async function cartSnapshot(db: any, ctx: Ctx) {
  const { user, limits } = await load(db, ctx);
  const rows = await lines(db, ctx.userId);
  const r = rows.length ? await findRestaurant(db, rows[0].d.restaurantId) : null;

  const items = rows.map(({ d, quantity }) => ({
    dish_id: d.id,
    name: d.name,
    quantity,
    unit_price: d.price,
    line_total: d.price * quantity,
  }));

  return {
    user,
    limits,
    restaurant: r,
    rows,
    view: {
      restaurant: r ? publicRestaurant(user, r) : null,
      items,
      total: items.reduce((s, i) => s + i.line_total, 0),
      eta_minutes: r
        ? Math.max(...rows.map((x) => x.d.prepMinutes)) + travel(user, r)
        : null,
    },
  };
}

export async function viewCart(ctx: Ctx) {
  return (await cartSnapshot(await getDb(), ctx)).view;
}

/** Locks the user's cart row so concurrent cart edits and checkouts serialize. */
async function lockCart(tx: any, userId: string) {
  await tx.insert(carts)
    .values({ userId })
    .onConflictDoUpdate({
      target: carts.userId,
      set: { userId },
    });
}

export async function addToCart(
  ctx: Ctx,
  input: {
    dish_id: string;
    quantity: number;
    mode?: 'add' | 'set';
    replace_cart?: boolean;
  },
) {
  const db = await getDb();
  const { mode = 'add', quantity } = input;

  if (!Number.isInteger(quantity) || quantity < (mode === 'set' ? 0 : 1) || quantity > 50) {
    throw new AppError('BAD_QUANTITY', 'Quantity must be 1-50 (or 0 with mode "set" to remove).');
  }

  await db.transaction(async (tx: any) => {
    await lockCart(tx, ctx.userId);

    const { limits } = await load(tx, ctx);
    const [d] = await tx.select().from(dishes).where(eq(dishes.id, input.dish_id));

    if (!d) {
      throw new AppError('NOT_FOUND', `No dish with id ${input.dish_id}.`, 404);
    }

    const mine = and(
      eq(cartItems.userId, ctx.userId),
      eq(cartItems.dishId, d.id),
    );

    if (mode === 'set' && quantity === 0) {
      return tx.delete(cartItems).where(mine);
    }

    const reason = blockReason(d, limits);

    if (reason) {
      throw new AppError(
        'BLOCKED_BY_PROFILE',
        `BLOCKED: ${d.name} ${reason}. It cannot be added for this user.`,
        403,
      );
    }

    const r = await findRestaurant(tx, d.restaurantId);

    if (!isOpen(r, clock())) {
      throw new AppError(
        'RESTAURANT_CLOSED',
        `${r.name} is closed (hours ${r.openHours} IST). Pick another restaurant.`,
        409,
      );
    }

    const current = await lines(tx, ctx.userId);

    if (current.some((l) => l.d.restaurantId !== r.id)) {
      if (!input.replace_cart) {
        throw new AppError(
          'CART_CONFLICT',
          'The cart holds another restaurant. Ask the user, then retry with replace_cart=true.',
          409,
        );
      }

      await tx.delete(cartItems).where(eq(cartItems.userId, ctx.userId));
    }

    const had = current.find((l) => l.d.id === d.id)?.quantity ?? 0;
    const next = mode === 'set' ? quantity : had + quantity;

    if (next > 50) {
      throw new AppError('BAD_QUANTITY', 'At most 50 of one dish.');
    }

    await tx.insert(cartItems)
      .values({ userId: ctx.userId, dishId: d.id, quantity: next })
      .onConflictDoUpdate({
        target: [cartItems.userId, cartItems.dishId],
        set: { quantity: next },
      });

    await tx.update(carts)
      .set({ restaurantId: r.id })
      .where(eq(carts.userId, ctx.userId));
  });

  return viewCart(ctx);
}

/** Every rule that must hold at preview time AND again at placement time. */
function assertOrderable(s: Awaited<ReturnType<typeof cartSnapshot>>) {
  if (!s.restaurant) {
    throw new AppError('EMPTY_CART', 'The cart is empty.');
  }

  if (!isOpen(s.restaurant, clock())) {
    throw new AppError(
      'RESTAURANT_CLOSED',
      `${s.restaurant.name} is closed (hours ${s.restaurant.openHours} IST).`,
      409,
    );
  }

  if (s.restaurant.city !== s.user.city) {
    throw new AppError(
      'OUT_OF_CITY',
      `${s.restaurant.name} is in ${s.restaurant.city}; it does not deliver to ${s.user.city}.`,
      409,
    );
  }

  for (const { d } of s.rows) {
    const reason = blockReason(d, s.limits);

    if (reason) {
      throw new AppError(
        'BLOCKED_BY_PROFILE',
        `BLOCKED: ${d.name} ${reason}. Remove it from the cart.`,
        403,
      );
    }
  }
}

const cartHash = (s: Awaited<ReturnType<typeof cartSnapshot>>) =>
  sha(JSON.stringify([
    s.restaurant?.id,
    s.view.items,
    s.user.address,
    s.user.city,
  ]));

async function newConfirmation(
  db: any,
  ctx: Ctx,
  s: Awaited<ReturnType<typeof cartSnapshot>>,
  largeAck: boolean,
) {
  const id = `cf_${randomUUID()}`;
  const expiresAt = new Date(Date.now() + CONFIRM_TTL_MS);

  await db.insert(confirmations).values({
    id,
    userId: ctx.userId,
    cartHash: cartHash(s),
    total: s.view.total,
    largeAck,
    limits: s.limits,
    expiresAt,
  });

  return { id, expiresAt };
}

export async function previewOrder(
  ctx: Ctx,
  caps: { max_total?: number; max_eta_minutes?: number } = {},
) {
  const db = await getDb();
  const s = await cartSnapshot(db, ctx);

  assertOrderable(s);

  if (caps.max_total && s.view.total > caps.max_total) {
    throw new AppError(
      'OVER_LIMIT',
      `Total ₹${s.view.total} is above the user's limit of ₹${caps.max_total}. Change the cart.`,
      409,
    );
  }

  if (caps.max_eta_minutes && s.view.eta_minutes! > caps.max_eta_minutes) {
    throw new AppError(
      'TOO_SLOW',
      `ETA ${s.view.eta_minutes} min is above the user's limit of ${caps.max_eta_minutes} min.`,
      409,
    );
  }

  const c = await newConfirmation(db, ctx, s, false);

  return {
    confirmation_id: c.id,
    expires_at: c.expiresAt.toISOString(),
    restaurant: s.view.restaurant!,
    items: s.view.items,
    total: s.view.total,
    eta_minutes: s.view.eta_minutes!,
    address: s.user.address,
    over_default_budget: s.view.total > s.user.budget,
    requires_second_confirmation: s.view.total > LARGE_ORDER,
  };
}

export async function placeOrder(ctx: Ctx, confirmationId: string) {
  const db = await getDb();

  return db.transaction(async (tx: any) => {
    await lockCart(tx, ctx.userId);

    const [c] = await tx.update(confirmations)
      .set({ usedAt: new Date() })
      .where(and(
        eq(confirmations.id, confirmationId),
        eq(confirmations.userId, ctx.userId),
        isNull(confirmations.usedAt),
        gt(confirmations.expiresAt, new Date()),
      ))
      .returning();

    if (!c) {
      throw new AppError(
        'BAD_CONFIRMATION',
        'Confirmation id is invalid, expired or already used. Call preview_order again.',
        409,
      );
    }

    const s = await cartSnapshot(tx, {
      userId: ctx.userId,
      extra: {
        diets: [...c.limits.diets, ...(ctx.extra?.diets ?? [])],
        allergens: [...c.limits.allergens, ...(ctx.extra?.allergens ?? [])],
      },
    });

    assertOrderable(s);

    if (cartHash(s) !== c.cartHash) {
      throw new AppError(
        'CART_CHANGED',
        'Cart, price or address changed since preview. Call preview_order again.',
        409,
      );
    }

    if (s.view.total > LARGE_ORDER && !c.largeAck) {
      const again = await newConfirmation(tx, ctx, s, true);

      return {
        status: 'RECONFIRM_REQUIRED' as const,
        confirmation_id: again.id,
        total: s.view.total,
        message: `Order NOT placed. ₹${s.view.total} is above ₹${LARGE_ORDER}. Ask the user to confirm again, then call place_order with this new confirmation_id.`,
      };
    }

    // MCP clients that do not select a method default to COD.
    const paymentMethod: PaymentMethod = ctx.paymentMethod ?? 'COD';
    const isUpi = paymentMethod === 'UPI';

    const id = `ord_${randomUUID().slice(0, 12)}`;
    const paymentReference = isUpi ? `DEMO_UPI_${randomUUID().slice(0, 8)}` : null;

    await tx.insert(orders).values({
      id,
      userId: ctx.userId,
      restaurantId: s.restaurant!.id,
      restaurantName: s.restaurant!.name,
      items: s.view.items.map(({ line_total: _, ...i }) => i),
      total: s.view.total,
      address: s.user.address,
      status: 'PLACED',
      prepMinutes: Math.max(...s.rows.map((x) => x.d.prepMinutes)),
      etaMinutes: s.view.eta_minutes!,
      createdAt: new Date(),
      paymentMethod,
      paymentStatus: isUpi ? 'PAID' : 'PENDING',
      paymentReference,
    });

    await tx.delete(cartItems).where(eq(cartItems.userId, ctx.userId));

    return {
      status: 'PLACED' as const,
      order_id: id,
      total: s.view.total,
      eta_minutes: s.view.eta_minutes!,
      payment_method: paymentMethod,
      payment_status: isUpi ? 'PAID' : 'PENDING',
      payment_reference: paymentReference,
      message: isUpi
        ? `Order ${id} placed. Demo UPI payment successful. No real money was transferred.`
        : `Order ${id} placed. Cash on delivery selected. Payment is due on delivery.`,
    };
  });
}

/** Serverless-friendly simulator: status is a function of elapsed time, persisted when read. */
export function statusAt(
  o: { status: string; createdAt: Date; prepMinutes: number; etaMinutes: number },
  now = Date.now(),
) {
  if (o.status === 'CANCELLED' || o.status === 'DELIVERED') {
    return o.status;
  }

  const min = ((now - o.createdAt.getTime()) / 60_000) *
    Number(process.env.SIM_SPEED ?? 2);

  if (min < 1) return 'PLACED';
  if (min < 2) return 'ACCEPTED';
  if (min < 2 + o.prepMinutes) return 'PREPARING';

  return min < Math.max(o.etaMinutes, o.prepMinutes + 3)
    ? 'OUT_FOR_DELIVERY'
    : 'DELIVERED';
}

async function refresh(db: any, o: typeof orders.$inferSelect) {
  const status = statusAt(o);

  let paymentStatus = o.paymentStatus;

  if (status === 'DELIVERED' && o.paymentMethod === 'COD') {
    paymentStatus = 'PAID';
  }

  if (status === 'CANCELLED' && o.paymentMethod === 'UPI' && o.paymentStatus === 'PAID') {
    paymentStatus = 'REFUND_PENDING';
  }

  if (status !== o.status || paymentStatus !== o.paymentStatus) {
    await db.update(orders)
      .set({ status, paymentStatus })
      .where(and(
        eq(orders.id, o.id),
        eq(orders.status, o.status),
      ));
  }

  return {
    order_id: o.id,
    status,
    restaurant_name: o.restaurantName,
    items: o.items,
    total: o.total,
    eta_minutes: o.etaMinutes,
    address: o.address,
    placed_at: o.createdAt.toISOString(),
    payment_method: o.paymentMethod,
    payment_status: paymentStatus,
    payment_reference: o.paymentReference,
  };
}

export async function listOrders(ctx: Ctx, limit = 5) {
  const db = await getDb();

  const rows = await db.select()
    .from(orders)
    .where(eq(orders.userId, ctx.userId))
    .orderBy(desc(orders.createdAt))
    .limit(limit);

  return Promise.all(rows.map((o: typeof orders.$inferSelect) => refresh(db, o)));
}

async function ownOrder(
  db: any,
  ctx: Ctx,
  orderId?: string,
): Promise<typeof orders.$inferSelect> {
  const [o] = await db.select()
    .from(orders)
    .where(and(
      eq(orders.userId, ctx.userId),
      orderId ? eq(orders.id, orderId) : undefined,
    ))
    .orderBy(desc(orders.createdAt))
    .limit(1);

  if (!o) {
    throw new AppError('NOT_FOUND', 'No such order for this user.', 404);
  }

  return o;
}

export async function trackOrder(ctx: Ctx, orderId?: string) {
  const db = await getDb();
  return refresh(db, await ownOrder(db, ctx, orderId));
}

export async function cancelOrder(ctx: Ctx, orderId: string) {
  const db = await getDb();
  const o = await ownOrder(db, ctx, orderId);
  const { status } = await refresh(db, o);

  if (status !== 'PLACED' && status !== 'ACCEPTED') {
    throw new AppError(
      'CANNOT_CANCEL',
      `Order is ${status}; it can only be cancelled before preparation.`,
      409,
    );
  }

  await db.update(orders)
    .set({
      status: 'CANCELLED',
      ...(o.paymentMethod === 'UPI' ? { paymentStatus: 'REFUND_PENDING' } : {}),
    })
    .where(eq(orders.id, o.id));

  return {
    order_id: o.id,
    status: 'CANCELLED',
    payment_method: o.paymentMethod,
    payment_status: o.paymentMethod === 'UPI' ? 'REFUND_PENDING' : o.paymentStatus,
  };
}
