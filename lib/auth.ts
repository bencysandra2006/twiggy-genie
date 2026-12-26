import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, users, tokens } from './db';
import { AppError, CITIES, DIETS, normalizeAllergens, normalizeCity } from './domain';

export type User = typeof users.$inferSelect;
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const diet = z.preprocess((v) => (v === 'non-veg' ? 'nonveg' : v), z.enum(DIETS));
export const profileSchema = z.object({
  name: z.string().trim().min(1).max(60), address: z.string().trim().min(3).max(200), city: z.string(),
  diet, allergens: z.array(z.string()).max(20), budget: z.number().int().positive().max(100000),
});
export const signupSchema = profileSchema.extend({ email: z.string().email().max(200), password: z.string().min(8).max(100) });
export const evalProfileSchema = z.object({
  diet, allergens: z.array(z.string()).max(20).default([]), city: z.string(), budget: z.number().int().positive().max(100000).default(500),
});

function location(city: string) {
  const c = normalizeCity(city);
  return { city: c, lat: CITIES[c][0], lng: CITIES[c][1] };
}
const hashPassword = (pw: string, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pw, salt, 32).toString('hex')}`;

export async function createUser(p: z.infer<typeof profileSchema>, email: string, password?: string): Promise<User> {
  const db = await getDb();
  const row = { ...p, ...location(p.city), allergens: normalizeAllergens(p.allergens), id: randomUUID(), email: email.toLowerCase(), password: password ? hashPassword(password) : null };
  const [u] = await db.insert(users).values(row).onConflictDoNothing().returning();
  if (!u) throw new AppError('EMAIL_TAKEN', 'That email is already registered', 409);
  return u;
}

export async function updateProfile(userId: string, p: z.infer<typeof profileSchema>) {
  const db = await getDb();
  await db.update(users).set({ ...p, ...location(p.city), allergens: normalizeAllergens(p.allergens) }).where(eq(users.id, userId));
}

export async function issueToken(userId: string) {
  const token = `tg_${randomBytes(32).toString('base64url')}`;
  const db = await getDb();
  await db.insert(tokens).values({ hash: sha(token), userId, expiresAt: new Date(Date.now() + 90 * 864e5) });
  return token;
}
export async function revokeToken(token: string) {
  const db = await getDb();
  await db.delete(tokens).where(eq(tokens.hash, sha(token)));
}

export async function login(email: string, password: string) {
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
  const bad = new AppError('BAD_LOGIN', 'Wrong email or password', 401);
  if (!u?.password) throw bad;
  if (u.lockedUntil && u.lockedUntil > new Date()) throw new AppError('LOCKED', 'Too many attempts. Try again in 15 minutes.', 429);
  const ok = timingSafeEqual(Buffer.from(u.password), Buffer.from(hashPassword(password, u.password.split(':')[0])));
  const fails = ok ? 0 : u.failedLogins + 1;
  await db.update(users).set({ failedLogins: fails % 8, lockedUntil: fails >= 8 ? new Date(Date.now() + 9e5) : null }).where(eq(users.id, u.id));
  if (!ok) throw bad;
  return u;
}

export async function userForToken(token: string | undefined | null): Promise<User | null> {
  if (!token) return null;
  const db = await getDb();
  const [row] = await db.select({ u: users }).from(tokens).innerJoin(users, eq(users.id, tokens.userId))
    .where(and(eq(tokens.hash, sha(token)), gt(tokens.expiresAt, new Date())));
  return row?.u ?? null;
}
