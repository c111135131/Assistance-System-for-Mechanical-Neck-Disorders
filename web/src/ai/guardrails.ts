// AI 教練的護欄：摘要裡的數字必須出自工具結果；不能出現診斷或用藥字眼；紅旗或疼痛大增時直接給固定訊息。
import type { ScreeningRecord, SessionRecord } from '../data/types';

/** 全形數字與小數點轉半形 */
function toHalfWidth(s: string): string {
  return s.replace(/[０-９．－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

/** 取出文字中的數字；忽略行首的清單編號（「1.」「2、」「3)」） */
export function extractNumbers(text: string): number[] {
  const cleaned = toHalfWidth(text).replace(/^\s*\d+\s*[.、)）]\s*/gm, '');
  return (cleaned.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

/** 工具輸出裡所有數字（含字串中的數字），並加入常見的改寫形式 */
export function collectAllowedNumbers(outputs: unknown): number[] {
  const out: number[] = [];
  const add = (n: number) => {
    if (!Number.isFinite(n)) return;
    const a = Math.abs(n);
    out.push(a, Math.round(a * 10) / 10, Math.round(a));
    // 0–1 的比例常被說成百分比
    if (a > 0 && a <= 1) out.push(Math.round(a * 100));
  };
  const walk = (v: unknown) => {
    if (typeof v === 'number') add(v);
    else if (typeof v === 'string') extractNumbers(v).forEach(add);
    else if (Array.isArray(v)) {
      add(v.length);
      v.forEach(walk);
    } else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(outputs);
  return out;
}

export function findUngroundedNumbers(text: string, toolOutputs: unknown): number[] {
  const allowed = collectAllowedNumbers(toolOutputs);
  return extractNumbers(text).filter((x) => !allowed.some((y) => Math.abs(x - y) <= 0.051));
}

/** 摘要中的每個數字都能在工具結果中找到才算通過 */
export function numbersAreGrounded(text: string, toolOutputs: unknown): boolean {
  return findUngroundedNumbers(text, toolOutputs).length === 0;
}

const FORBIDDEN = /(診斷為|診斷是|你患有|你得了|確診|處方|藥物|止痛藥|消炎藥|肌肉鬆弛劑|服用|劑量|開刀|手術)/;

/** 出現診斷或用藥字眼就不採用 */
export function violatesContentPolicy(text: string): boolean {
  return FORBIDDEN.test(text);
}

export type ShortCircuit = { kind: 'red-flag' } | { kind: 'pain-up-2'; painIncrease: number } | null;

/** 紅旗陽性（還沒有重新篩檢解除）或上一次訓練疼痛增加 ≥ 2 → 不呼叫 LLM */
export function checkShortCircuit(
  latestSessions: readonly SessionRecord[],
  screening: ScreeningRecord | null,
): ShortCircuit {
  if (screening?.redFlags?.positive) return { kind: 'red-flag' };
  const last = latestSessions[0];
  if (last && last.painAfter - last.painBefore >= 2) {
    return { kind: 'pain-up-2', painIncrease: last.painAfter - last.painBefore };
  }
  return null;
}

/** 去識別化檢查：輸出中不能出現姓名、Email、uid 等字串 */
export function containsIdentifiers(outputs: unknown, identifiers: (string | null | undefined)[]): boolean {
  const json = JSON.stringify(outputs);
  return identifiers.some((id) => typeof id === 'string' && id.length >= 2 && json.includes(id));
}
