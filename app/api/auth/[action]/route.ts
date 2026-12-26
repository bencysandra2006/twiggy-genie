import { z } from 'zod';
import { createUser, issueToken, login, revokeToken, signupSchema, profileSchema, updateProfile } from '@/lib/auth';
import { COOKIE, cookieToken, handle, jsonBody, requireUser } from '@/lib/http';
import { AppError } from '@/lib/domain';

const session = (token: string, maxAge = 30 * 86400) =>
  Response.json({ ok: true }, { headers: { 'Set-Cookie': `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}` } });

export const GET = handle(async (req, { params }) => {
  if ((await params).action !== 'me') throw new AppError('NOT_FOUND', 'Not found', 404);
  const { id, email, name, address, city, diet, allergens, budget } = await requireUser(req);
  return Response.json({ id, email, name, address, city, diet, allergens, budget });
});

export const POST = handle(async (req, { params }) => {
  const { action } = await params;
  const body = await jsonBody(req);
  if (action === 'signup') {
    const p = signupSchema.parse(body);
    const { email, password, ...profile } = p;
    return session(await issueToken((await createUser(profile, email, password)).id));
  }
  if (action === 'login') {
    const p = z.object({ email: z.string(), password: z.string().max(100) }).parse(body);
    return session(await issueToken((await login(p.email, p.password)).id));
  }
  if (action === 'logout') {
    const t = cookieToken(req);
    if (t) await revokeToken(t);
    return session('', 0);
  }
  const user = await requireUser(req);
  if (action === 'token') return Response.json({ token: await issueToken(user.id) });
  if (action === 'profile') { await updateProfile(user.id, profileSchema.parse(body)); return Response.json({ ok: true }); }
  throw new AppError('NOT_FOUND', 'Not found', 404);
});
