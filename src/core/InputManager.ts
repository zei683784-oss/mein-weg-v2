import type { EventBus } from './EventBus';

export interface MoveVector {
  readonly x: number;
  readonly y: number;
}

export interface LookDelta {
  readonly dx: number;
  readonly dy: number;
}

/**
 * Single Source of Truth for player input.
 * TouchControls writes here; gameplay systems (e.g. PlayerController) only read from here
 * and never subscribe to pointer/touch/keyboard DOM events directly.
 */
export class InputManager {
  private moveX = 0;
  private moveY = 0;
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private readonly pressedKeys = new Set<string>();
  private readonly unsubs: (() => void)[] = [];

  public constructor(eventBus: EventBus) {
    this.unsubs.push(
      eventBus.on('app:visibility', ({ hidden }) => {
        if (hidden) {
          this.resetAll();
        }
      }),
      eventBus.on('input:reset', () => {
        this.resetAll();
      }),
    );

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  public setMove(x: number, y: number): void {
    this.moveX = Math.max(-1, Math.min(1, x));
    this.moveY = Math.max(-1, Math.min(1, y));
  }

  public resetMove(): void {
    this.moveX = 0;
    this.moveY = 0;
  }

  public addLookDelta(dx: number, dy: number): void {
    this.lookDeltaX += dx;
    this.lookDeltaY += dy;
  }

  public getMove(): MoveVector {
    let x = this.moveX;
    let y = this.moveY;

    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) {
      x -= 1;
    }
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) {
      x += 1;
    }
    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) {
      y += 1;
    }
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) {
      y -= 1;
    }

    const len = Math.hypot(x, y);
    if (len > 1) {
      return { x: x / len, y: y / len };
    }

    return { x, y };
  }

  public consumeLookDelta(): LookDelta {
    const dx = this.lookDeltaX;
    const dy = this.lookDeltaY;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    return { dx, dy };
  }

  public resetAll(): void {
    this.moveX = 0;
    this.moveY = 0;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.pressedKeys.clear();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (
      event.code === 'KeyW' ||
      event.code === 'KeyA' ||
      event.code === 'KeyS' ||
      event.code === 'KeyD' ||
      event.code === 'ArrowUp' ||
      event.code === 'ArrowDown' ||
      event.code === 'ArrowLeft' ||
      event.code === 'ArrowRight'
    ) {
      this.pressedKeys.add(event.code);
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly handleWindowBlur = (): void => {
    this.resetAll();
  };

  public dispose(): void {
    this.resetAll();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
  }
}
