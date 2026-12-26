import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createMcpServer } from '@/lib/mcp';
import { userForToken } from '@/lib/auth';
import { bearer, handle } from '@/lib/http';

export const dynamic = 'force-dynamic';

// Stateless Streamable HTTP: a fresh server per request, identity only from the bearer token.
export const POST = handle(async (req) => {
  const user = await userForToken(bearer(req));
  if (!user) return Response.json({ error: 'UNAUTHORIZED' }, { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="twiggy"' } });
  const server = createMcpServer({ userId: user.id });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(req);
});
const notAllowed = () => new Response(null, { status: 405, headers: { Allow: 'POST' } });
export const GET = notAllowed;
export const DELETE = notAllowed;
