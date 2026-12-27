import { ENGINE_LIMITS } from '../data/constants';
import type { EventBus } from './EventBus';

export interface GameLoopCallbacks {
  readonly onUpdate: (dtSeconds: number) => void;
  readonly onPerfSample: (fps: number) => void;
}

/**
 * Single centralized requestAnimationFrame loop with clamped deltaTime
 * and automatic pause/resume on document visibilitychange.
 */
export class GameLoop {
  private readonly callbacks: GameLoopCallbacks;
  private readonly eventBus: EventBus;
  private readonly onVisibilityChangeBound: () => void;
  private rafId: number | null = null;
  private running = false;
  private lastTimestampMs: number | null = null;
  private fpsAccumSeconds = 0;
  private fpsFrameCount = 0;

  public constructor(eventBus: EventBus, callbacks: GameLoopCallbacks) {
    this.eventBus = eventBus;
    this.callbacks = callbacks;

    this.onVisibilityChangeBound = (): void => {
      const hidden = document.hidden;
      this.eventBus.emit('app:visibility', { hidden });

      if (hidden) {
        this.cancelFrame();
        this.lastTimestampMs = null;
        this.fpsAccumSeconds = 0;
        this.fpsFrameCount = 0;
      } else if (this.running) {
        this.lastTimestampMs = null;
        this.scheduleFrame();
      }
    };

    document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
  }

  public start(): void {
    if (this.running) {
      return;
    }

    this.running = true;
    this.lastTimestampMs = null;

    if (!document.hidden) {
      this.scheduleFrame();
    }
  }

  public stop(): void {
    this.running = false;
    this.cancelFrame();
    this.lastTimestampMs = null;
  }

  public dispose(): void {
    this.stop();
    document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
  }

  private scheduleFrame(): void {
    if (this.rafId !== null) {
      return;
    }

    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private cancelFrame(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly tick = (timestampMs: number): void => {
    this.rafId = null;

    if (!this.running || document.hidden) {
      return;
    }

    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = timestampMs;
      this.scheduleFrame();
      return;
    }

    const rawDtSeconds = Math.max(0, (timestampMs - this.lastTimestampMs) / 1000);
    this.lastTimestampMs = timestampMs;

    const clampedDtSeconds = Math.min(rawDtSeconds, ENGINE_LIMITS.maxDeltaSeconds);
    this.callbacks.onUpdate(clampedDtSeconds);

    this.fpsAccumSeconds += rawDtSeconds;
    this.fpsFrameCount += 1;

    if (this.fpsAccumSeconds >= ENGINE_LIMITS.perfSampleIntervalSeconds) {
      const fps = Math.round(this.fpsFrameCount / this.fpsAccumSeconds);
      this.callbacks.onPerfSample(fps);
      this.fpsAccumSeconds = 0;
      this.fpsFrameCount = 0;
    }

    this.scheduleFrame();
  };
}
