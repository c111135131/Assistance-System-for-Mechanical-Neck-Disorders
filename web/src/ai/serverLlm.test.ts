import { describe, expect, it } from 'vitest';
import { createServerLlm, toDeclaration } from './serverLlm';

describe('伺服器代理的 LLM 用戶端', () => {
  it('工具宣告轉成 Gemini 格式：小寫型別、必填欄位、列舉', () => {
    expect(
      toDeclaration({
        name: 'analyzeTrend',
        description: '趨勢',
        params: {
          metric: { type: 'string', description: '指標', enum: ['performance', 'pain'] },
          n: { type: 'integer', description: '筆數' },
        },
        optional: ['n'],
      }),
    ).toEqual({
      name: 'analyzeTrend',
      description: '趨勢',
      parameters: {
        type: 'object',
        properties: {
          metric: { type: 'string', format: 'enum', enum: ['performance', 'pain'], description: '指標' },
          n: { type: 'integer', description: '筆數' },
        },
        required: ['metric'],
      },
    });
    expect(toDeclaration({ name: 'getLatestScreening', description: '篩檢' })).toEqual({ name: 'getLatestScreening', description: '篩檢' });
  });

  it('模型回覆原樣放回歷史（含 thoughtSignature），工具結果以 user 角色送回', async () => {
    const bodies: { contents: { role: string; parts: Record<string, unknown>[] }[]; systemInstruction: string }[] = [];
    const replies = [
      { content: { role: 'model', parts: [{ functionCall: { name: 'getRecentSessions', args: { n: 7 } }, thoughtSignature: 'sig-1' }] } },
      { content: { role: 'model', parts: [{ text: '想一下', thought: true }, { text: '這週表現穩定。' }] } },
    ];
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(replies[bodies.length - 1]), { status: 200 });
    }) as typeof fetch;

    const chat = createServerLlm('gemini-3.5-flash-lite', fakeFetch).startChat({ system: '只用工具的數字', tools: [] });
    const t1 = await chat.send('今天練得怎麼樣？');
    expect(t1).toEqual({ text: null, calls: [{ name: 'getRecentSessions', args: { n: 7 } }] });
    const t2 = await chat.send([{ name: 'getRecentSessions', response: { count: 3 } }]);
    expect(t2).toEqual({ text: '這週表現穩定。', calls: [] });

    const second = bodies[1];
    expect(second.systemInstruction).toBe('只用工具的數字');
    expect(second.contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(second.contents[1].parts[0].thoughtSignature).toBe('sig-1');
    expect(second.contents[2].parts[0]).toEqual({ functionResponse: { name: 'getRecentSessions', response: { count: 3 } } });
  });

  it('伺服器錯誤時拋出中文訊息（AI 教練會改用離線摘要）', async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ error: '伺服器沒有設定 GEMINI_API_KEY' }), { status: 503 })) as typeof fetch;
    const chat = createServerLlm('m', fakeFetch).startChat({ system: '', tools: [] });
    await expect(chat.send('hi')).rejects.toThrow('GEMINI_API_KEY');
  });
});
