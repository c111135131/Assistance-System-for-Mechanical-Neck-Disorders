import {useDevice} from '../state/device';
import {stopVoice} from '../voice/manager';
// React 與 poseHub 之間的小橋樑。
import { useEffect, useRef, useState } from 'react';
import { poseHub } from '../core/pose/PoseHub';
import type { HeadAngles } from '../core/pose/types';
import type { Effect, TestInput } from '../screening/effects';
import { runEffects } from './feedback';

/** 最新頭部角度，限制重繪頻率（預設每秒 15 次） */
export function useHeadAngles(hz = 15): HeadAngles | undefined {
  const [a, setA] = useState<HeadAngles | undefined>(() => poseHub.latest());
  useEffect(() => {
    const id = setInterval(() => setA(poseHub.latest()), 1000 / hz);
    return () => clearInterval(id);
  }, [hz]);
  return a;
}

interface Machine<V> {
  handle(input: TestInput): Effect[];
  readonly view: V;
}

/**
 * 把測驗流程接上姿態資料：每筆樣本都送進流程、執行效果，並以固定頻率更新畫面用的 view。
 * 回傳 view 與送出 UI 事件（START / SKIP / STOP / REDO）的函式。
 */
export function useMachine<V>(machine: Machine<V> | null, opts: { onEffects?: (fx: Effect[]) => void } = {}) {
  const [view, setView] = useState<V | null>(machine ? machine.view : null);
  const onFx = useRef(opts.onEffects);
  onFx.current = opts.onEffects;

  useEffect(() => {
    if (!machine) return;
    setView(machine.view);
    const apply = (fx: Effect[]) => {
      if (fx.length === 0) return;
      runEffects(useDevice.getState().status.state==="streaming"?fx:fx.filter(e=>e.type!=="speak"));
      onFx.current?.(fx);
      setView(machine.view);
    };
    const unsub = poseHub.onAngles((a) => apply(machine.handle({ type: 'sample', a })));
    const id = setInterval(() => setView(machine.view), 100);
    return () => {
      stopVoice();unsub();
      clearInterval(id);
    };
  }, [machine]);

  const send = (type: 'START' | 'SKIP' | 'STOP' | 'REDO') => {
    if (!machine) return;
    stopVoice();
    const fx = machine.handle({ type });
    runEffects(useDevice.getState().status.state==="streaming"?fx:fx.filter(e=>e.type!=="speak"));
    onFx.current?.(fx);
    setView(machine.view);
  };

  return { view, send };
}

/** Esc 鍵：停止 */
export function useEscape(cb: () => void): void {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') ref.current();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
}
