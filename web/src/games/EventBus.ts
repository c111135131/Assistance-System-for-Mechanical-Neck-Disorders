import type { GameProgress, PauseReason, SessionResult } from './types';

interface GameEventMap {
  'game:stop': void;
  'game:progress': GameProgress;
  'game:pause': { reason: PauseReason };
  'game:resume': void;
  'game:status': { message: string };
  'game:music-silence': boolean;
  'game:end': SessionResult;
}

type EventName = keyof GameEventMap;
type Handler<K extends EventName> = (payload: GameEventMap[K]) => void;

class GameBus {
  private handlers = new Map<EventName, Set<(p: unknown) => void>>();

  on<K extends EventName>(event: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    const listener = fn as (payload: unknown) => void;
    set.add(listener);
    return () => { set.delete(listener); };
  }

  emit<K extends EventName>(event: K, ...payload: GameEventMap[K] extends void ? [] : [GameEventMap[K]]): void {
    for (const fn of [...(this.handlers.get(event) ?? [])]) fn(payload[0]);
  }
}

export const EventBus = new GameBus();
