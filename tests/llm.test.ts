// Checks our parsing of the Gemini SSE wire format against a stubbed response (not the live API).
import { afterEach, expect, it, vi } from 'vitest';
import { gemini } from '../lib/llm';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('reassembles split SSE chunks and keeps thought signatures', async () => {
  vi.stubEnv('GEMINI_API_KEY', 'test');
  const sse = [
    { candidates: [{ content: { parts: [{ text: 'Hi' }] } }] },
    { candidates: [{ content: { parts: [{ functionCall: { name: 'view_cart', args: {} }, thoughtSignature: 'sig' }] } }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, thoughtsTokenCount: 2 } },
  ].map((c) => `data: ${JSON.stringify(c)}\r\n\r\n`).join('');
  const bytes = new TextEncoder().encode(sse);
  vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
    start(c) { for (let i = 0; i < bytes.length; i += 11) c.enqueue(bytes.slice(i, i + 11)); c.close(); },
  })));
  let text = '';
  const r = await gemini({ system: '', contents: [], tools: [], onText: (t) => (text += t) });
  expect(text).toBe('Hi');
  expect(r.parts[1].thoughtSignature).toBe('sig');
  expect(r.usage).toEqual({ input: 7, output: 5 });
});
