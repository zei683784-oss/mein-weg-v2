import { INITIAL_GAME_CONFIG, type SceneId } from '../data/constants';

/**
 * Pure JSON-serializable application state (Single Source of Truth).
 * Never store Three.js instances, class instances, functions, Maps, or Sets here.
 */
export interface GameSettingsState {
  readonly lookSensitivity: number;
  readonly showPerfOverlay: boolean;
}

export interface GameState {
  readonly moneyEur: number;
  readonly day: number;
  readonly timeMinutes: number;
  readonly energy: number;
  readonly activeScene: SceneId;
  readonly repairsCompleted: number;
  readonly settings: GameSettingsState;
}

type StateListener = (next: GameState, prev: GameState) => void;

export function createInitialGameState(): GameState {
  return {
    moneyEur: INITIAL_GAME_CONFIG.startingMoneyEur,
    day: INITIAL_GAME_CONFIG.startingDay,
    timeMinutes: INITIAL_GAME_CONFIG.startingTimeMinutes,
    energy: INITIAL_GAME_CONFIG.startingEnergy,
    activeScene: 'wg-room',
    repairsCompleted: 0,
    settings: {
      lookSensitivity: INITIAL_GAME_CONFIG.defaultLookSensitivity,
      showPerfOverlay: INITIAL_GAME_CONFIG.defaultShowPerfOverlay,
    },
  };
}

function cloneState(state: GameState): GameState {
  return {
    moneyEur: state.moneyEur,
    day: state.day,
    timeMinutes: state.timeMinutes,
    energy: state.energy,
    activeScene: state.activeScene,
    repairsCompleted: state.repairsCompleted,
    settings: {
      lookSensitivity: state.settings.lookSensitivity,
      showPerfOverlay: state.settings.showPerfOverlay,
    },
  };
}

export class StateStore {
  private state: GameState;
  private readonly listeners = new Set<StateListener>();

  public constructor(initialState: GameState = createInitialGameState()) {
    this.state = cloneState(initialState);
  }

  public getState(): GameState {
    return cloneState(this.state);
  }

  public update(updater: (current: GameState) => GameState): void {
    const prev = this.state;
    const next = cloneState(updater(cloneState(prev)));
    this.state = next;

    for (const listener of Array.from(this.listeners)) {
      listener(cloneState(next), cloneState(prev));
    }
  }

  public setActiveScene(sceneId: SceneId): void {
    if (this.state.activeScene === sceneId) {
      return;
    }

    this.update((current) => ({
      ...current,
      activeScene: sceneId,
    }));
  }

  public setPerfOverlayVisible(visible: boolean): void {
    if (this.state.settings.showPerfOverlay === visible) {
      return;
    }

    this.update((current) => ({
      ...current,
      settings: {
        ...current.settings,
        showPerfOverlay: visible,
      },
    }));
  }

  public togglePerfOverlay(): void {
    this.setPerfOverlayVisible(!this.state.settings.showPerfOverlay);
  }

  public setLookSensitivity(sensitivity: number): void {
    const clamped = Math.min(0.012, Math.max(0.001, sensitivity));
    if (this.state.settings.lookSensitivity === clamped) {
      return;
    }

    this.update((current) => ({
      ...current,
      settings: {
        ...current.settings,
        lookSensitivity: clamped,
      },
    }));
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  public select<T>(
    selector: (state: GameState) => T,
    onChange: (value: T) => void,
  ): () => void {
    let lastValue = selector(this.getState());
    onChange(lastValue);

    return this.subscribe((next) => {
      const nextValue = selector(next);
      if (!Object.is(lastValue, nextValue)) {
        lastValue = nextValue;
        onChange(nextValue);
      }
    });
  }

  public clearListeners(): void {
    this.listeners.clear();
  }
}
