// Exercises a running server over real HTTP with the official MCP client.
// Usage: npm run smoke -- https://your-app.vercel.app
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const res = await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }) });
const { token } = await res.json();
assert.ok(token, 'no token');
assert.equal((await fetch(`${base}/mcp`, { method: 'POST' })).status, 401);
const client = new Client({ name: 'smoke', version: '1' });
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
const names = (await client.listTools()).tools.map((t) => t.name);
console.log('tools:', names.join(', '));
assert.equal(names.length, 8);
const call = async (name: string, args: any = {}) => {
  const r: any = await client.callTool({ name, arguments: args });
  console.log(`${name}: ${r.isError ? r.content[0].text : 'ok'}`);
  return r.structuredContent;
};
const found = await call('search_restaurants', { max_price: 300 });
assert.ok(found.restaurants.length, 'nothing open right now');
const { restaurant_id, dishes } = found.restaurants[0];
await call('get_menu', { restaurant_id });
await call('add_to_cart', { dish_id: dishes[0].dish_id, quantity: 1 });
await call('view_cart');
assert.equal(await call('place_order', { confirmation_id: 'made-up' }), undefined);
const p = await call('preview_order');
const placed = await call('place_order', { confirmation_id: p.confirmation_id });
await call('track_order', { order_id: placed.order_id });
await call('cancel_order', { order_id: placed.order_id });
console.log('SMOKE PASSED');
process.exit(0);
