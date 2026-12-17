// AI 教練的 Gemini 代理：金鑰只在伺服器，網頁送來對話內容，這裡轉給 Gemini generateContent。
// 網頁送的只有去識別化的統計數字（見 web/src/ai）。免費層送出的內容可能被 Google 用於改善產品。

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface GenerateRequest {
  systemInstruction?: string;
  contents: unknown[];
  tools?: unknown[];
}

export interface GenerateResponse {
  /** 模型這一輪的 content，原樣回傳（含 thoughtSignature），網頁要原封不動放回對話歷史 */
  content: { role: string; parts: Record<string, unknown>[] } | null;
  finishReason: string | null;
  model: string;
}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

/** 簡單的每分鐘呼叫上限（本機單一使用環境，全域計算即可） */
export class RateLimiter {
  private calls: number[] = [];
  private perMinute: number;
  constructor(perMinute: number) {
    this.perMinute = perMinute;
  }
  take(now = Date.now()): boolean {
    this.calls = this.calls.filter((t) => t > now - 60_000);
    if (this.calls.length >= this.perMinute) return false;
    this.calls.push(now);
    return true;
  }
}

export async function generate(
  req: GenerateRequest,
  opts: { apiKey: string; model: string; fetchImpl?: typeof fetch },
): Promise<GenerateResponse> {
  if (!opts.apiKey) throw new HttpError(503, '伺服器沒有設定 GEMINI_API_KEY，AI 教練改用離線摘要');
  if (!Array.isArray(req.contents) || req.contents.length === 0 || req.contents.length > 40) {
    throw new HttpError(400, 'contents 必須是 1–40 筆的陣列');
  }
  const body = {
    contents: req.contents,
    ...(req.tools ? { tools: req.tools } : {}),
    ...(req.systemInstruction ? { systemInstruction: { parts: [{ text: req.systemInstruction }] } } : {}),
    generationConfig: { maxOutputTokens: 1024 },
  };
  const res = await (opts.fetchImpl ?? fetch)(`${ENDPOINT}/${encodeURIComponent(opts.model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new HttpError(502, `Gemini 回應錯誤 ${res.status}：${text.slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    candidates?: { content?: GenerateResponse['content']; finishReason?: string }[];
  };
  const c = json.candidates?.[0];
  return { content: c?.content ?? null, finishReason: c?.finishReason ?? null, model: opts.model };
}
