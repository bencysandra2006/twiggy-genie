import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import * as shop from './commerce';
import { AppError } from './domain';

const restaurant = z.object({ restaurant_id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), rating: z.number(), open: z.boolean(), travel_minutes: z.number() });
const dish = z.object({ dish_id: z.string(), name: z.string(), price: z.number(), veg_type: z.string(), jain_friendly: z.boolean(), spice_level: z.number(), allergens: z.array(z.string()), prep_minutes: z.number(), rating: z.number() });
const line = z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number(), line_total: z.number() });
const cart = { restaurant: restaurant.nullable(), items: z.array(line), total: z.number(), eta_minutes: z.number().nullable() };
const posInt = z.number().int().positive();

export function createMcpServer(ctx: shop.Ctx) {
  const server = new McpServer({ name: 'twiggy', version: '1.0.0' });
  function tool<I extends z.ZodRawShape>(name: string, description: string, inputSchema: I, outputSchema: z.ZodRawShape, readOnly: boolean, run: (args: z.infer<z.ZodObject<I>>) => Promise<any>) {
    server.registerTool(name, { description, inputSchema, outputSchema, annotations: { readOnlyHint: readOnly, openWorldHint: false } } as any, (async (args: any) => {
      try {
        const data = await run(args);
        return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
      } catch (e) {
        if (!(e instanceof AppError)) console.error(e);
        const body = e instanceof AppError ? { error: e.code, message: e.message } : { error: 'INTERNAL', message: 'Something went wrong.' };
        return { isError: true, content: [{ type: 'text', text: JSON.stringify(body) }] };
      }
    }) as any);
  }

  tool('search_restaurants', "Search restaurants and dishes in the user's city. Results already exclude dishes that break the user's diet or allergens. eta_minutes = prep + travel.", {
    query: z.string().max(80).optional().describe('Words that must all appear in dish name, restaurant name or cuisine'),
    cuisine: z.string().max(40).optional(), veg: z.boolean().optional(), min_price: posInt.optional(), max_price: posInt.optional().describe('Per dish, rupees'),
    min_rating: z.number().min(0).max(5).optional(), max_eta_minutes: posInt.optional(),
    min_spice: z.number().int().min(1).max(5).optional(), max_spice: z.number().int().min(1).max(5).optional(),
    open_only: z.boolean().optional(), limit: z.number().int().min(1).max(20).optional(),
  }, { city: z.string(), total_matches: z.number(), restaurants: z.array(restaurant.extend({ eta_minutes: z.number(), dishes: z.array(dish) })) }, true,
  (a) => shop.searchRestaurants(ctx, a));

  tool('get_menu', 'Menu of one restaurant. "blocked" lists dishes this user must not order.', { restaurant_id: z.string() },
    { restaurant, dishes: z.array(dish), blocked: z.array(z.object({ dish_id: z.string(), name: z.string(), reason: z.string() })) }, true,
    (a) => shop.getMenu(ctx, a.restaurant_id));

  tool('add_to_cart', 'Add a dish. mode "set" sets the exact quantity (0 removes), useful for "make it two" or swaps. replace_cart empties another restaurant\'s cart; only after the user agrees.', {
    dish_id: z.string(), quantity: z.number().int().min(0).max(50), mode: z.enum(['add', 'set']).optional(), replace_cart: z.boolean().optional(),
  }, cart, false, (a) => shop.addToCart(ctx, a));

  tool('view_cart', 'Current cart.', {}, cart, true, () => shop.viewCart(ctx));

  tool('preview_order', 'Price the cart and get a confirmation_id (valid 5 minutes, single use). Show the preview to the user and wait for an explicit yes before place_order.', {
    max_total: posInt.optional().describe("Fail if the total exceeds the user's stated limit"), max_eta_minutes: posInt.optional(),
  }, {
    confirmation_id: z.string(), expires_at: z.string(), restaurant, items: z.array(line), total: z.number(), eta_minutes: z.number(),
    address: z.string(), over_default_budget: z.boolean(), requires_second_confirmation: z.boolean(),
  }, false, (a) => shop.previewOrder(ctx, a));

  tool('place_order', 'Place the previewed order. Only after the user explicitly said yes. Orders above ₹2000 return RECONFIRM_REQUIRED once: ask the user again.', { confirmation_id: z.string() },
    { status: z.enum(['PLACED', 'RECONFIRM_REQUIRED']), total: z.number(), message: z.string(), order_id: z.string().optional(), eta_minutes: z.number().optional(), confirmation_id: z.string().optional() },
    false, (a) => shop.placeOrder(ctx, a.confirmation_id));

  tool('track_order', 'Status of an order (latest if order_id omitted).', { order_id: z.string().optional() }, {
    order_id: z.string(), status: z.string(), restaurant_name: z.string(), total: z.number(), eta_minutes: z.number(), address: z.string(), placed_at: z.string(),
    items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number() })),
  }, true, (a) => shop.trackOrder(ctx, a.order_id));

  tool('cancel_order', 'Cancel an order that is still PLACED or ACCEPTED. Only when the user asks.', { order_id: z.string() },
    { order_id: z.string(), status: z.string() }, false, (a) => shop.cancelOrder(ctx, a.order_id));

  return server;
}
