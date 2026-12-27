import type { SceneId } from '../data/constants';

export type InputMode = 'explore' | 'focus';

export type InteractableId =
  | 'interact_bed'
  | 'interact_workbench'
  | 'interact_door'
  | 'interact_pc_slot'
  | 'interact_laptop';

export type FocusTarget = 'workbench' | 'laptop';

export interface InteractTarget {
  readonly id: InteractableId;
  readonly label: string;
}

export interface PerfStatsPayload {
  readonly fps: number;
  readonly drawCalls: number;
  readonly triangles: number;
}

/**
 * Every event declared here MUST be documented in ARCHITECTURE.md (Section 4).
 */
export interface EventMap {
  'scene:request': { readonly sceneId: SceneId };
  'app:visibility': { readonly hidden: boolean };
  'perf:stats': PerfStatsPayload;
  'perf:toggle': undefined;
  'fullscreen:toggle': undefined;
  'input:reset': undefined;
  'input:mode': { readonly mode: InputMode };
  'interact:target': { readonly target: InteractTarget | null };
  'interact:trigger': undefined;
  'focus:changed': { readonly target: FocusTarget | null };
  'focus:exit': undefined;
  'bed:interact': undefined;
  'door:interact': undefined;
  'hud:toast': { readonly message: string };
}

type EventKey = keyof EventMap;
type EventHandler<K extends EventKey> = (payload: EventMap[K]) => void;

export class EventBus {
  private readonly listeners = new Map<EventKey, Set<(payload: never) => void>>();

  public on<K extends EventKey>(event: K, handler: EventHandler<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set<(payload: never) => void>();
      this.listeners.set(event, set);
    }

    const wrapped = handler as (payload: never) => void;
    set.add(wrapped);

    return (): void => {
      this.off(event, handler);
    };
  }

  public off<K extends EventKey>(event: K, handler: EventHandler<K>): void {
    const set = this.listeners.get(event);
    if (!set) {
      return;
    }

    set.delete(handler);
    if (set.size === 0) {
      this.listeners.delete(event);
    }
  }

  public emit<K extends EventKey>(
    event: K,
    ...args: EventMap[K] extends undefined ? [] : [payload: EventMap[K]]
  ): void {
    const set = this.listeners.get(event);
    if (!set) {
      return;
    }

    const payload = args[0] as never;
    for (const listener of Array.from(set)) {
      listener(payload);
    }
  }

  public clear(): void {
    this.listeners.clear();
  }
}
