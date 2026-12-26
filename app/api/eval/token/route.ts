import { randomUUID } from 'node:crypto';
import { createUser, evalProfileSchema, issueToken } from '@/lib/auth';
import { handle, jsonBody } from '@/lib/http';

// Public by contract. Creates an isolated throwaway user with no password.
export const POST = handle(async (req) => {
  const p = evalProfileSchema.parse(await jsonBody(req));
  const id = randomUUID();
  const user = await createUser({ ...p, name: 'Eval user', address: `Eval address, ${p.city}` }, `eval-${id}@twiggy.invalid`);
  return Response.json({ token: await issueToken(user.id) });
});
