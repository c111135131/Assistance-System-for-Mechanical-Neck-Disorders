// 多個模組共用的介面文字與語音提示。
import type { RomDirection } from '../screening/normative';

export const ROM_LABEL: Record<RomDirection, string> = {
  flexion: '屈曲（低頭）',
  extension: '伸展（抬頭）',
  lateralLeft: '左側彎',
  lateralRight: '右側彎',
  rotationLeft: '左旋轉',
  rotationRight: '右旋轉',
};

export const ROM_SHORT: Record<RomDirection, string> = {
  flexion: '低頭',
  extension: '抬頭',
  lateralLeft: '往左側彎',
  lateralRight: '往右側彎',
  rotationLeft: '向左轉',
  rotationRight: '向右轉',
};

export const ROM_SPEECH: Record<RomDirection, string> = {
  flexion: '慢慢低頭，下巴往胸口靠近，到底停住',
  extension: '慢慢抬頭往上看，到底停住',
  lateralLeft: '耳朵慢慢往左肩靠近，臉保持朝前，到底停住',
  lateralRight: '耳朵慢慢往右肩靠近，臉保持朝前，到底停住',
  rotationLeft: '頭慢慢向左轉，到底停住',
  rotationRight: '頭慢慢向右轉，到底停住',
};

export const SPEECH = {
  sitStill: '請坐好，背靠椅背，看向正前方，保持不動',
  ready: '準備',
  goodReturn: '很好，慢慢回到正中',
  romDone: '活動度量測完成',
  skipDirection: '沒有偵測到動作，先略過這個方向',
  moveToward: (dir: string) => `請${dir}`,
  repeatTrial: (reason: string) => `${reason}，這次重做`,
  lookCenter: '請睜眼看著畫面中央的圓點，保持不動',
  closeEyes: '請閉上眼睛',
  turnTo: (side: '左' | '右') => `向${side}轉到底`,
  returnCenter: '回到你覺得的正中，停住',
  openEyes: '可以張開眼睛了',
  jpeDone: '閉眼歸位測驗完成',
  turnFurther: '請再轉多一點',
} as const;

export const ROM_FLAG_LABEL = {
  offPlane: '動作偏離平面',
  tooFast: '動作太快',
  noReturn: '沒有回到正中',
  implausible: '數值過大，可能有軀幹代償',
  dataGap: '訊號中斷',
} as const;

export const JPE_FLAG_LABEL = {
  smallExcursion: '轉頭幅度不足 30°',
  unstable: '沒有停穩',
  offPlane: '轉頭時低頭或歪頭太多',
  dataGap: '訊號中斷',
} as const;

export const LEVEL_LABEL = {
  green: '良好',
  yellow: '注意',
  red: '需加強',
  na: '未測',
} as const;

export const SOURCE_LABEL = {
  ble: 'IMU 頭帶',
  camera: '鏡頭估計',
  mock: '模擬',
  replay: '重播',
} as const;

// ---- 篩檢邏輯新增（附加在檔尾，不改既有匯出）----

/** 鏡頭看到肩膀或軀幹跟著動的無效原因 */
export const ROM_TRUNK_FLAG_LABEL = '肩膀或軀幹跟著動（代償）';

export const JPE_SPEECH = {
  closeEyesKeep: '請保持閉眼',
  relocateUnstable: '沒有停穩，這次重做',
  smallExcursion: '轉頭幅度不夠，這次重做',
} as const;

// ---- 資料層與 AI 教練新增（附加在檔尾，不改既有匯出）----

/** AI 教練與 CSV 用的遊戲名稱（遊戲 id 見 data/types.ts 的 GameId） */
export const COACH_GAME_LABEL = {
  romCatch: '接星星',
  relocation: '暗中尋寶',
  butterfly: '追蝴蝶',
  chinTuck: '縮下巴',
} as const;

/** AI 教練摘要的標籤 */
export const COACH_LABEL = {
  ai: 'AI 摘要',
  offline: '離線摘要',
  system: '系統摘要',
  safety: '安全提醒',
} as const;

export const COACH_TEXT = {
  defaultQuestion: '我今天練得怎麼樣？',
  noData: '還沒有訓練紀錄。先完成一次篩檢和一局遊戲，教練就能幫你整理進度。',
  redFlag:
    '最近一次篩檢的安全問卷有需要注意的回答，建議先暫停自主訓練並就醫評估；醫師確認可以運動後，重新做一次篩檢、安全問卷都回答「否」，才會重新開放訓練。',
  painUp: (n: number) =>
    `上次訓練後疼痛增加了 ${n} 分，今天建議先休息，不要做會痛的動作。如果疼痛持續、加劇，或出現手麻、頭暈，請就醫。`,
  disclaimer: '這是練習紀錄的整理，不是醫療診斷。',
} as const;

export const COACH_RULE_LABEL: Record<string, string> = {
  'red-flag': '紅旗陽性：暫停訓練',
  'pain-up-2': '訓練後疼痛增加 2 分以上：降低難度並休息',
  'pain-up-1': '訓練後疼痛增加 1 分：維持難度',
  'perf-high': '上次表現高於目標（約 75%）：難度已提高',
  'perf-low': '上次表現低於目標：難度已降低',
  'perf-ok': '表現接近目標：維持難度',
  'first-time': '第一次練這個遊戲：從目前難度開始',
  'emphasis': '依篩檢結果加強弱項',
  'ndi-cap': 'NDI 重度以上：難度上限 50%',
  'retest-rom': '連續 3 次高難度且表現好：建議重測活動度',
};
