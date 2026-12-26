
import { pgTable, text, integer, boolean, doublePrecision, jsonb, timestamp } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import restaurantsJson from '../data/restaurants.json';
import dishesJson from '../data/dishes.json';
import type { Diet, Restrictions } from './domain';

const ts = (n: string) => timestamp(n, { withTimezone: true });

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  password: text('password'),
  name: text('name').notNull(),
  address: text('address').notNull(),
  city: text('city').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  diet: text('diet').$type<Diet>().notNull(),
  allergens: jsonb('allergens').$type<string[]>().notNull(),
  budget: integer('budget').notNull(),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: ts('locked_until'),
});

export const tokens = pgTable('tokens', {
  hash: text('hash').primaryKey(),
  userId: text('user_id').notNull(),
  expiresAt: ts('expires_at').notNull(),
});

export const restaurants = pgTable('restaurants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  city: text('city').notNull(),
  cuisine: text('cuisine').notNull(),
  description: text('description').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  rating: doublePrecision('rating').notNull(),
  openHours: text('open_hours').notNull(),
  isOpen: boolean('is_open').notNull(),
  priceBand: integer('price_band').notNull(),
});

export const dishes = pgTable('dishes', {
  id: text('id').primaryKey(),
  restaurantId: text('restaurant_id').notNull(),
  name: text('name').notNull(),
  vegType: text('veg_type').notNull(),
  jainFriendly: boolean('jain_friendly').notNull(),
  spiceLevel: integer('spice_level').notNull(),
  allergens: jsonb('allergens').$type<string[]>().notNull(),
  price: integer('price').notNull(),
  prepMinutes: integer('prep_minutes').notNull(),
  rating: doublePrecision('rating').notNull(),
});

export const carts = pgTable('carts', {
  userId: text('user_id').primaryKey(),
  restaurantId: text('restaurant_id'),
});

export const cartItems = pgTable('cart_items', {
  userId: text('user_id').notNull(),
  dishId: text('dish_id').notNull(),
  quantity: integer('quantity').notNull(),
});

export const confirmations = pgTable('confirmations', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  cartHash: text('cart_hash').notNull(),
  total: integer('total').notNull(),
  largeAck: boolean('large_ack').notNull(),
  limits: jsonb('limits').$type<Restrictions>().notNull(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
});

export type OrderItem = {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
};

export type PaymentMethod = 'COD' | 'UPI';
export type PaymentStatus = 'PENDING' | 'PAID' | 'REFUND_PENDING';
export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  restaurantId: text('restaurant_id').notNull(),
  restaurantName: text('restaurant_name').notNull(),
  items: jsonb('items').$type<OrderItem[]>().notNull(),
  total: integer('total').notNull(),
  address: text('address').notNull(),
  status: text('status').notNull(),
  prepMinutes: integer('prep_minutes').notNull(),
  etaMinutes: integer('eta_minutes').notNull(),
  createdAt: ts('created_at').notNull(),
  paymentMethod: text('payment_method').$type<PaymentMethod>().notNull().default('COD'),
  paymentStatus: text('payment_status').$type<PaymentStatus>().notNull().default('PENDING'),
  paymentReference: text('payment_reference'),
});

export type AgentState = {
  history: any[];
  pending: string | null;
  limits: Restrictions;
  maxTotal?: number;
  maxEta?: number;
};

export const agentState = pgTable('agent_state', {
  userId: text('user_id').primaryKey(),
  state: jsonb('state').$type<AgentState>().notNull(),
});

export const DDL = `
CREATE TABLE IF NOT EXISTS users(
 id text PRIMARY KEY, email text NOT NULL UNIQUE, password text,
 name text NOT NULL, address text NOT NULL, city text NOT NULL,
 lat double precision NOT NULL, lng double precision NOT NULL,
 diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
 allergens jsonb NOT NULL, budget integer NOT NULL CHECK (budget > 0),
 failed_logins integer NOT NULL DEFAULT 0, locked_until timestamptz
);

CREATE TABLE IF NOT EXISTS tokens(
 hash text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
 expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurants(
 id text PRIMARY KEY, name text NOT NULL, city text NOT NULL,
 cuisine text NOT NULL, description text NOT NULL,
 lat double precision NOT NULL, lng double precision NOT NULL,
 rating double precision NOT NULL, open_hours text NOT NULL,
 is_open boolean NOT NULL, price_band integer NOT NULL
);

CREATE TABLE IF NOT EXISTS dishes(
 id text PRIMARY KEY,
 restaurant_id text NOT NULL REFERENCES restaurants,
 name text NOT NULL, veg_type text NOT NULL,
 jain_friendly boolean NOT NULL, spice_level integer NOT NULL,
 allergens jsonb NOT NULL, price integer NOT NULL,
 prep_minutes integer NOT NULL, rating double precision NOT NULL
);

CREATE INDEX IF NOT EXISTS dishes_restaurant ON dishes(restaurant_id);

CREATE TABLE IF NOT EXISTS carts(
 user_id text PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 restaurant_id text REFERENCES restaurants
);

CREATE TABLE IF NOT EXISTS cart_items(
 user_id text NOT NULL REFERENCES carts ON DELETE CASCADE,
 dish_id text NOT NULL REFERENCES dishes,
 quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 50),
 PRIMARY KEY(user_id, dish_id)
);

CREATE TABLE IF NOT EXISTS confirmations(
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
 cart_hash text NOT NULL, total integer NOT NULL,
 large_ack boolean NOT NULL, limits jsonb NOT NULL,
 expires_at timestamptz NOT NULL, used_at timestamptz
);

CREATE TABLE IF NOT EXISTS orders(
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users ON DELETE CASCADE,
 restaurant_id text NOT NULL, restaurant_name text NOT NULL,
 items jsonb NOT NULL, total integer NOT NULL,
 address text NOT NULL, status text NOT NULL,
 prep_minutes integer NOT NULL, eta_minutes integer NOT NULL,
 created_at timestamptz NOT NULL,
 payment_method text NOT NULL DEFAULT 'COD',
 payment_status text NOT NULL DEFAULT 'PENDING',
 payment_reference text
);

-- Safely upgrade existing databases without deleting existing orders.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'COD';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'PENDING';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_reference text;

CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS agent_state(
 user_id text PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 state jsonb NOT NULL
);
`;

export async function migrateAndSeed(db: any) {
  for (const stmt of DDL.split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.execute(sql.raw(stmt));
  }

  const rs = (restaurantsJson as any[]).map((r) => ({
    ...r,
    openHours: r.open_hours,
    isOpen: r.is_open,
    priceBand: r.price_band,
  }));

  const ds = (dishesJson as any[]).map((d) => ({
    ...d,
    restaurantId: d.restaurant_id,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    prepMinutes: d.prep_minutes,
  }));

  await db.insert(restaurants).values(rs).onConflictDoNothing();

  for (let i = 0; i < ds.length; i += 500) {
    await db.insert(dishes).values(ds.slice(i, i + 500)).onConflictDoNothing();
  }
}

async function connect(): Promise<any> {
  if (process.env.DATABASE_URL) {
    const { Pool, neonConfig } = await import('@neondatabase/serverless');
    const { drizzle } = await import('drizzle-orm/neon-serverless');

    neonConfig.webSocketConstructor = WebSocket;

    return drizzle(new Pool({ connectionString: process.env.DATABASE_URL }));
  }

  if (process.env.VERCEL) {
    throw new Error('DATABASE_URL is required on Vercel');
  }

  // Local development only: embedded Postgres, migrated and seeded automatically.
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');

  const db = drizzle(new PGlite(process.env.PGLITE_DIR ?? '.pglite'));
  await migrateAndSeed(db);

  return db;
}

const g = globalThis as unknown as { twiggyDb?: Promise<any> };

export const getDb = () =>
  (g.twiggyDb ??= connect().catch((e) => {
    g.twiggyDb = undefined;
    throw e;
  }));
