import { ZodError } from 'zod';
import { userForToken } from './auth';
import { AppError } from './domain';

export const COOKIE = 'tg_session';
export const bearer = (req: Request) => req.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
export const cookieToken = (req: Request) => req.headers.get('cookie')?.match(/(?:^|;\s*)tg_session=([^;]+)/)?.[1];
export async function requireUser(req: Request) {
  const user = await userForToken(bearer(req) ?? cookieToken(req));
  if (!user) throw new AppError('UNAUTHORIZED', 'Log in first', 401);
  return user;
}
/** JSON-only writes: a cross-site HTML form cannot send this content type. */
export async function jsonBody(req: Request) {
  if (!req.headers.get('content-type')?.startsWith('application/json')) throw new AppError('BAD_CONTENT_TYPE', 'Send application/json', 415);
  return req.json().catch(() => { throw new AppError('BAD_JSON', 'Invalid JSON'); });
}
export function handle(fn: (req: Request, ctx: any) => Promise<Response>) {
  return async (req: Request, ctx: any) => {
    try { return await fn(req, ctx); } catch (e) {
      if (e instanceof AppError) return Response.json({ error: e.code, message: e.message }, { status: e.status });
      if (e instanceof ZodError) return Response.json({ error: 'VALIDATION', message: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }, { status: 400 });
      console.error(e);
      return Response.json({ error: 'INTERNAL', message: 'Server error' }, { status: 500 });
    }
  };
}
