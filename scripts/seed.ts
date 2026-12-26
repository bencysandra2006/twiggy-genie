import { getDb, migrateAndSeed } from '../lib/db';
import { createUser } from '../lib/auth';

const db = await getDb(); // the embedded database seeds itself; Neon is seeded here
if (process.env.DATABASE_URL) await migrateAndSeed(db);
await createUser(
  { name: 'Demo', address: '12 MG Road', city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 500 },
  'demo@twiggy.test', process.env.DEMO_PASSWORD || 'twiggy-demo-123',
).catch((e) => { if (e.code !== 'EMAIL_TAKEN') throw e; });
console.log('Seeded 120 restaurants, 3000 dishes and the demo user.');
process.exit(0);
