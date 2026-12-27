import type { SceneId } from '../data/constants';
import type { RepairPartId } from '../data/repairCatalog';

export type InputMode = 'explore' | 'focus';

export type InteractableId =
  | 'interact_bed'
  | 'interact_workbench'
  | 'interact_door'
  | 'interact_pc_slot'
  | 'interact_laptop';

export type FocusTarget = 'workbench' | 'laptop';

export type RepairFailReason =
  | 'cover_closed'
  | 'healthy_part'
  | 'wrong_part'
  | 'wrong_spec'
  | 'out_of_order'
  | 'no_spare_selected'
  | 'story_locked';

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
  'repair:toggleCover': undefined;
  'repair:inspectPart': { readonly part: RepairPartId };
  'repair:removePart': { readonly part: RepairPartId };
  'repair:selectSpare': { readonly spareIndex: number };
  'repair:installPart': { readonly part: RepairPartId };
  'repair:powerOn': undefined;
  'repair:spawnNext': undefined;
  'repair:partRemoved': { readonly part: RepairPartId };
  'repair:partInstalled': { readonly part: RepairPartId };
  'repair:completed': { readonly jobId: string; readonly rewardEur: number };
  'repair:failedAttempt': {
    readonly reason: RepairFailReason;
    readonly part: RepairPartId;
  };
  'repair:reset': undefined;
  'repair:toggleHitboxes': undefined;
  'repair:debugHit': { readonly target: string };
  'repair:hint': { readonly label: string; readonly part: RepairPartId };
  'story:toggleNebenjob': undefined;
  'day:sleepRequested': undefined;
  'day:ended': {
    readonly day: number;
    readonly earningsEur: number;
    readonly repairsCompleted: number;
  };
  'report:open': { readonly day: number };
  'report:close': undefined;
  'save:written': { readonly schemaVersion: number };
  'save:reset': undefined;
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
