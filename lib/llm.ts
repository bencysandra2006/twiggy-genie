export type ToolDecl = { name: string; description?: string; parametersJsonSchema: unknown };
export type LlmResult = { parts: any[]; usage: { input: number; output: number } };
export type Llm = (req: { system: string; contents: any[]; tools: ToolDecl[]; onText: (t: string) => void }) => Promise<LlmResult>;

export const gemini: Llm = async ({ system, contents, tools, onText }) => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;
  const body = JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, tools: [{ functionDeclarations: tools }] });
  let res!: Response;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body, signal: AbortSignal.timeout(120_000) });
    if (res.status !== 429 && res.status !== 503) break;
    if (attempt < 3) await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
  }
  if (!res.ok || !res.body) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const parts: any[] = [];
  const usage = { input: 0, output: 0 };
  let buffer = '';
  const decoder = new TextDecoder();
  const handle = (line: string) => {
    if (!line.startsWith('data:')) return;
    const chunk = JSON.parse(line.slice(5));
    for (const p of chunk.candidates?.[0]?.content?.parts ?? []) {
      parts.push(p); // kept verbatim: thought signatures must be echoed back
      if (p.text && !p.thought) onText(p.text);
    }
    const u = chunk.usageMetadata;
    if (u) { usage.input = u.promptTokenCount ?? 0; usage.output = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0); }
  };
  for await (const bytes of res.body as any) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    lines.forEach(handle);
  }
  handle(buffer);
  return { parts, usage };
};
