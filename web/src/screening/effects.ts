// 測驗流程輸出的副作用。流程本身不碰計時器或瀏覽器 API，由外層 hook 執行這些效果。
import type { HeadAngles } from '../core/pose/types';

export type Effect =
  | { type: 'speak'; text: string }
  | { type: 'beep'; kind: 'tick' | 'go' | 'ok' | 'warn' | 'done' }
  | { type: 'vibrate'; pattern: 1 | 2 | 3 }
  | { type: 'tare' };

export type TestInput =
  | { type: 'sample'; a: HeadAngles }
  | { type: 'START' }
  | { type: 'SKIP' }
  | { type: 'STOP' }
  | { type: 'REDO' };

export interface Speed {
  t: number;
  v: number;
}
