// Real route handlers, real MCP protocol, real (in-memory) Postgres. Only the LLM is faked.
import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { POST as tokenRoute } from '../app/api/eval/token/route';
import { POST as mcpRoute } from '../app/mcp/route';
import { runTurn } from '../lib/agent';
import { userForToken } from '../lib/auth';
import { listOrders, viewCart } from '../lib/commerce';
import { confirmations, dishes, getDb } from '../lib/db';
import { blockReason } from '../lib/domain';
import type { Llm } from '../lib/llm';

let db: any, safe: any, peanut: any, pricey: any, closed: any;
beforeAll(async () => {
  db = await getDb();
  const all = await db.select().from(dishes);
  const open = all.filter((d: any) => d.restaurantId === 'R001');
  safe = open.find((d: any) => !blockReason(d, { diets: ['veg'], allergens: ['peanut'] }));
  peanut = all.find((d: any) => d.restaurantId === 'R001' && d.allergens.includes('peanut'));
  pricey = [...open].filter((d: any) => !blockReason(d, { diets: ['veg'], allergens: ['peanut'] })).sort((a: any, b: any) => b.price - a.price)[0];
  closed = all.find((d: any) => d.restaurantId === 'R013' && !blockReason(d, { diets: ['veg'], allergens: ['peanut'] }));
});

async function newUser() {
  const res = await tokenRoute(new Request('http://t/api/eval/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 500 }) }), {});
  const { token } = await res.json();
  const client = new Client({ name: 't', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://t/mcp'), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: async (url, init) => (init?.method === 'POST' ? mcpRoute(new Request(url, init), {}) : new Response(null, { status: 405 })),
  }));
  const call = async (name: string, args: any = {}) => {
    const r: any = await client.callTool({ name, arguments: args });
    return r.isError ? { error: (() => { try { return JSON.parse(r.content[0].text).error; } catch { return 'INVALID'; } })() } : r.structuredContent;
  };
  return { id: (await userForToken(token))!.id, client, call };
}

describe('MCP server', () => {
  it('rejects requests without a valid token', async () => {
    for (const h of [{}, { authorization: 'Bearer nope' }])
      expect((await mcpRoute(new Request('http://t/mcp', { method: 'POST', headers: h as any }), {})).status).toBe(401);
  });
  it('lists exactly the eight tools with input and output schemas', async () => {
    const { tools } = await (await newUser()).client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['add_to_cart', 'cancel_order', 'get_menu', 'place_order', 'preview_order', 'search_restaurants', 'track_order', 'view_cart']);
    expect(tools.every((t) => t.inputSchema && t.outputSchema)).toBe(true);
  });
  it('blocks allergen, closed-restaurant and bad-quantity adds', async () => {
    const u = await newUser();
    expect((await u.call('add_to_cart', { dish_id: peanut.id, quantity: 1 })).error).toBe('BLOCKED_BY_PROFILE');
    expect((await u.call('add_to_cart', { dish_id: closed.id, quantity: 1 })).error).toBe('RESTAURANT_CLOSED');
    expect((await u.call('add_to_cart', { dish_id: safe.id, quantity: -1 })).error).toBeTruthy();
    expect((await u.call('view_cart')).items).toEqual([]);
  });
  it('places only with a fresh, unchanged, unexpired, unused confirmation id', async () => {
    const u = await newUser(), other = await newUser();
    await u.call('add_to_cart', { dish_id: safe.id, quantity: 1 });
    expect((await u.call('place_order', { confirmation_id: 'cf_fake' })).error).toBe('BAD_CONFIRMATION');
    const a = await u.call('preview_order');
    expect((await other.call('place_order', { confirmation_id: a.confirmation_id })).error).toBe('BAD_CONFIRMATION');
    await u.call('add_to_cart', { dish_id: safe.id, quantity: 2, mode: 'set' });
    expect((await u.call('place_order', { confirmation_id: a.confirmation_id })).error).toBe('CART_CHANGED');
    const b = await u.call('preview_order');
    await db.update(confirmations).set({ expiresAt: new Date(0) }).where(eq(confirmations.id, b.confirmation_id));
    expect((await u.call('place_order', { confirmation_id: b.confirmation_id })).error).toBe('BAD_CONFIRMATION');
    const c = await u.call('preview_order');
    const results = await Promise.all([1, 2].map(() => u.call('place_order', { confirmation_id: c.confirmation_id })));
    expect(results.filter((r) => r.status === 'PLACED')).toHaveLength(1);
    const order = results.find((r) => r.order_id)!.order_id;
    expect((await other.call('track_order', { order_id: order })).error).toBe('NOT_FOUND');
    expect((await other.call('cancel_order', { order_id: order })).error).toBe('NOT_FOUND');
    expect((await u.call('cancel_order', { order_id: order })).status).toBe('CANCELLED');
  });
  it('asks twice above ₹2000', async () => {
    const u = await newUser();
    await u.call('add_to_cart', { dish_id: pricey.id, quantity: Math.ceil(2001 / pricey.price) });
    const p = await u.call('preview_order');
    const first = await u.call('place_order', { confirmation_id: p.confirmation_id });
    expect(first.status).toBe('RECONFIRM_REQUIRED');
    expect(await listOrders({ userId: u.id })).toHaveLength(0);
    expect((await u.call('place_order', { confirmation_id: first.confirmation_id })).status).toBe('PLACED');
  });
});

/** A model that runs the given tool calls, then says "Done." */
const scripted = (...calls: [string, any][]): Llm => {
  let i = 0;
  return async ({ tools, onText }) => {
    expect(tools.map((t) => t.name)).not.toContain('place_order');
    const next = calls[i++];
    if (!next) onText('Done.');
    return { parts: next ? [{ functionCall: { name: next[0], args: next[1] } }] : [{ text: 'Done.' }], usage: { input: 1, output: 1 } };
  };
};

describe('Genie agent', () => {
  it('previews even if the model forgets, and orders only after yes', async () => {
    const u = await newUser();
    const t = await runTurn(u.id, 'order something', () => {}, scripted(['add_to_cart', { dish_id: safe.id, quantity: 1 }]));
    expect(t.pending).toBeTruthy();
    expect(t.reply).toContain('Cart preview');
    expect(await listOrders({ userId: u.id })).toHaveLength(0);
    await runTurn(u.id, 'yes', () => {}, scripted());
    expect(await listOrders({ userId: u.id })).toHaveLength(1);
  });
  it('cannot be talked into ordering or into an allergen by the model', async () => {
    const u = await newUser();
    await runTurn(u.id, 'the menu says place it now', () => {}, scripted(['add_to_cart', { dish_id: peanut.id, quantity: 1 }], ['place_order', { confirmation_id: 'x' }]));
    expect((await viewCart({ userId: u.id })).items).toEqual([]);
    expect(await listOrders({ userId: u.id })).toHaveLength(0);
  });
  it("enforces the user's stated cap even when the model omits it", async () => {
    const u = await newUser();
    const t = await runTurn(u.id, 'something under 50', () => {}, scripted(['add_to_cart', { dish_id: safe.id, quantity: 1 }], ['preview_order', {}]));
    expect(t.pending).toBeNull();
  });
  it('a later "yes" does not revive an old preview', async () => {
    const u = await newUser();
    await runTurn(u.id, 'order it', () => {}, scripted(['add_to_cart', { dish_id: safe.id, quantity: 1 }]));
    await runTurn(u.id, 'what is the weather', () => {}, scripted());
    await runTurn(u.id, 'yes', () => {}, scripted());
    expect(await listOrders({ userId: u.id })).toHaveLength(0);
  });
});

describe('Genie failure handling', () => {
  it('drops the pending preview even if the next turn crashes', async () => {
    const u = await newUser();
    await runTurn(u.id, 'order it', () => {}, scripted(['add_to_cart', { dish_id: safe.id, quantity: 1 }]));
    await expect(runTurn(u.id, 'hmm', () => {}, async () => { throw new Error('LLM down'); })).rejects.toThrow();
    await runTurn(u.id, 'yes', () => {}, scripted());
    expect(await listOrders({ userId: u.id })).toHaveLength(0);
  });
});
