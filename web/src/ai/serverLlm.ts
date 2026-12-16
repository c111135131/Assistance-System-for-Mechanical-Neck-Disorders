// 透過本機伺服器（/api/ai/generate）呼叫 Gemini。金鑰只在伺服器，網頁看不到。
// 對話歷史存在這裡：模型每一輪的 content 原封不動放回去（Gemini 3 的 thoughtSignature 也在裡面）。
import type { LlmClient, LlmTurn, ToolSpec } from './types';

type Part = Record<string, unknown> & {
  text?: string;
  thought?: boolean;
  functionCall?: { name: string; args?: Record<string, unknown> };
};
interface Content {
  role: string;
  parts: Part[];
}

/** 轉成 Gemini 的 functionDeclarations（OpenAPI 子集，型別用小寫） */
export function toDeclaration(t: ToolSpec): Record<string, unknown> {
  if (!t.params || Object.keys(t.params).length === 0) return { name: t.name, description: t.description };
  const properties: Record<string, unknown> = {};
  for (const [key, p] of Object.entries(t.params)) {
    properties[key] = p.enum
      ? { type: 'string', format: 'enum', enum: p.enum, description: p.description }
      : { type: p.type, description: p.description };
  }
  const required = Object.keys(t.params).filter((k) => !(t.optional ?? []).includes(k));
  return { name: t.name, description: t.description, parameters: { type: 'object', properties, ...(required.length ? { required } : {}) } };
}

export function createServerLlm(model: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): LlmClient {
  return {
    model,
    startChat({ system, tools }) {
      const history: Content[] = [];
      const declared = [{ functionDeclarations: tools.map(toDeclaration) }];
      return {
        async send(message): Promise<LlmTurn> {
          const parts: Part[] =
            typeof message === 'string'
              ? [{ text: message }]
              : message.map((r) => ({ functionResponse: { name: r.name, response: r.response } }));
          history.push({ role: 'user', parts });
          const res = await fetchImpl('/api/ai/generate', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ systemInstruction: system, contents: history, tools: declared }),
          });
          if (!res.ok) {
            const j = (await res.json().catch(() => null)) as { error?: string } | null;
            throw new Error(j?.error ?? `AI 代理錯誤 ${res.status}`);
          }
          const { content } = (await res.json()) as { content: Content | null };
          const reply: Content = content ?? { role: 'model', parts: [] };
          history.push(reply);
          const calls = reply.parts
            .filter((p) => p.functionCall)
            .map((p) => ({ name: p.functionCall!.name, args: p.functionCall!.args ?? {} }));
          const text = calls.length
            ? null
            : reply.parts
                .filter((p) => typeof p.text === 'string' && !p.thought)
                .map((p) => p.text)
                .join('')
                .trim() || null;
          return { text, calls };
        },
      };
    },
  };
}
