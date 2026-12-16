// 遊戲名稱與說明集中在這裡；改名只要改這一個檔案。
import type { GameId } from './types';

export type EmphasisKey = 'rom' | 'relocation' | 'butterfly' | 'chinTuck';

export interface GameInfo {
  name: string;
  /** 對應的臨床運動 */
  exercise: string;
  /** 給使用者看的一句話玩法 */
  howTo: string;
  instructions: string[];
  artwork: string;
  backdrop: number;
  /** 需要側拍鏡頭（縮下巴） */
  needsPostureCamera: boolean;
  /** 需要頭部姿態來源（頭帶、鏡頭臉部追蹤或模擬） */
  needsPose: boolean;
  emphasisKey: EmphasisKey;
  /** 建議時長（秒） */
  defaultDurationSec: number;
}

export const GAME_INFO: Record<GameId, GameInfo> = {
  romCatch: {
    name: '接星星',
    exercise: '活動度訓練',
    howTo: '轉頭、抬頭、低頭讓光球碰到星星並停一下，光環門出現時則側頭讓光球穿過',
    instructions: ['坐好並看向正前方', '用頭部動作移動光球，碰到星星後停一下', '光環門出現時，輕輕把耳朵往同側肩膀靠，讓光球穿過光環並停住'],
    artwork: '/training/star-catching.jpg',
    backdrop: 0x171d38,
    needsPostureCamera: false,
    needsPose: true,
    emphasisKey: 'rom',
    defaultDurationSec: 180,
  },
  relocation: {
    name: '暗中尋寶',
    exercise: '本體感覺訓練',
    howTo: '先記住寶藏的位置，回到中間後畫面會變暗，憑感覺把頭轉回寶藏的位置停住',
    instructions: ['把光球移到發光寶藏上，記住它的位置', '慢慢回到正中，畫面變暗時依提示閉眼', '憑感覺慢慢轉回寶藏位置並停穩一秒，聽到提示後張眼看誤差'],
    artwork: '/training/treasure.jpg',
    backdrop: 0x182c3b,
    needsPostureCamera: false,
    needsPose: true,
    emphasisKey: 'relocation',
    defaultDurationSec: 180,
  },
  butterfly: {
    name: '追蝴蝶',
    exercise: '動作控制訓練',
    howTo: '用頭部光點跟著飛行的目標走，越貼近分數越高',
    instructions: ['看著蝴蝶前方的引導線，讓頭部光球平順地跟上', '光球亮起完整綠圈表示跟上，橘色缺口圈表示可以慢慢靠近'],
    artwork: '/training/butterfly.jpg',
    backdrop: 0x172e2d,
    needsPostureCamera: false,
    needsPose: true,
    emphasisKey: 'butterfly',
    defaultDurationSec: 150,
  },
  chinTuck: {
    name: '縮下巴',
    exercise: '深層頸屈肌訓練',
    howTo: '側面鏡頭看著你，下巴往後收（像做雙下巴）並維持到圓圈填滿',
    instructions: ['側身面對鏡頭，讓鼻尖、耳朵和肩膀入鏡', '聽從提示把下巴水平往後收，維持到提示放鬆'],
    artwork: '/training/chin-tuck.jpg',
    backdrop: 0x132333,
    needsPostureCamera: true,
    needsPose: false,
    emphasisKey: 'chinTuck',
    defaultDurationSec: 300,
  },
};

export function gameForEmphasis(key: EmphasisKey): GameId {
  return (Object.keys(GAME_INFO) as GameId[]).find((g) => GAME_INFO[g].emphasisKey === key)!;
}
