// 寫入前的基本檢查（取代 Firestore 安全規則裡的欄位檢查）。回傳錯誤訊息，沒問題時回傳 null。

type Json = Record<string, unknown>;

export const GAME_IDS = ['romCatch', 'relocation', 'butterfly', 'chinTuck'];
const SOURCES = ['ble', 'camera', 'mock', 'replay'];
const IMUS = ['BNO085', 'MPU6050', 'camera', 'none'];
const MOUNTS = ['calibrated', 'stored', 'preset', 'not-needed'];

export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isIso = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isPain = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10;
const isUnit = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1;

/** 每筆篩檢與訓練都要帶的來源資訊 */
function provenance(r: Json): string | null {
  if (r.schemaVersion !== 1) return 'schemaVersion 必須是 1';
  if (typeof r.algoVersion !== 'string' || !r.algoVersion) return '缺少 algoVersion';
  if (!SOURCES.includes(r.source as string)) return 'source 不正確';
  if (!IMUS.includes(r.imu as string)) return 'imu 不正確';
  if (!MOUNTS.includes(r.mount as string)) return 'mount 不正確';
  if (!isIso(r.createdAt)) return 'createdAt 必須是 ISO 時間字串';
  return null;
}

export function checkScreening(r: unknown): string | null {
  if (!isObject(r)) return '篩檢紀錄必須是物件';
  const p = provenance(r);
  if (p) return p;
  if (r.kind !== 'full' && r.kind !== 'postureOnly') return 'kind 必須是 full 或 postureOnly';
  if (r.nprs !== null && r.nprs !== undefined && !isPain(r.nprs)) return 'nprs 必須是 0–10 的整數';
  if (!isObject(r.summary)) return '缺少 summary';
  return null;
}

export function checkSession(r: unknown): string | null {
  if (!isObject(r)) return '訓練紀錄必須是物件';
  const p = provenance(r);
  if (p) return p;
  if (!GAME_IDS.includes(r.game as string)) return 'game 不正確';
  if (!isPain(r.painBefore) || !isPain(r.painAfter)) return '疼痛分數必須是 0–10 的整數';
  if (!isUnit(r.performance)) return 'performance 必須在 0–1';
  if (!isUnit(r.difficultyBefore) || !isUnit(r.difficultyAfter)) return '難度必須在 0–1';
  if (typeof r.durationSec !== 'number' || r.durationSec < 0) return 'durationSec 不正確';
  return null;
}

export function checkSessionUpdate(u: unknown): string | null {
  if (!isObject(u) || !isObject(u.progress) || !isObject(u.difficulty)) return '缺少 progress 或 difficulty';
  for (const [g, d] of Object.entries(u.difficulty)) {
    if (!GAME_IDS.includes(g) || !isUnit(d)) return 'difficulty 不正確';
  }
  return null;
}

export function checkCoachNote(n: unknown): string | null {
  if (!isObject(n)) return '教練紀錄必須是物件';
  if (!isIso(n.createdAt)) return 'createdAt 必須是 ISO 時間字串';
  if (typeof n.summary !== 'string') return '缺少 summary';
  return null;
}

/** 使用者可以改的欄位 */
const PROFILE_FIELDS = ['displayName', 'consentAt', 'birthYear', 'sex', 'progress', 'difficulty', 'settings', 'skins'];

export function checkProfilePatch(p: unknown): string | null {
  if (!isObject(p)) return '資料必須是物件';
  for (const k of Object.keys(p)) if (!PROFILE_FIELDS.includes(k)) return `不能修改欄位 ${k}`;
  if ('displayName' in p && (typeof p.displayName !== 'string' || !p.displayName.trim() || p.displayName.length > 40)) {
    return '名稱必須是 1–40 個字';
  }
  if ('skins' in p && (!isObject(p.skins) || Object.entries(p.skins).some(([game, tier]) =>
    !GAME_IDS.includes(game) || ![0, 1, 3, 7].includes(tier as number)))) return '遊戲造型不正確';
  return null;
}

export function checkNewProfile(p: unknown): string | null {
  if (!isObject(p)) return '缺少 profile';
  if (typeof p.displayName !== 'string' || !p.displayName.trim() || p.displayName.length > 40) return '名稱必須是 1–40 個字';
  if (!isObject(p.progress) || !isObject(p.difficulty) || !isObject(p.settings)) return 'profile 欄位不完整';
  return null;
}
