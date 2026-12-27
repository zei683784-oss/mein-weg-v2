import type { EventBus, InputMode } from './EventBus';

export interface MoveVector {
  readonly x: number;
  readonly y: number;
}

export interface LookDelta {
  readonly dx: number;
  readonly dy: number;
}

export type FocusGestureKind = 'none' | 'tap' | 'pull';

export interface FocusGesture {
  kind: FocusGestureKind;
  ndcX: number;
  ndcY: number;
}

const FOCUS_HOLD_PULL_SECONDS = 0.48;

/**
 * Single Source of Truth for player input across both modes documented in ARCHITECTURE.md:
 * - 'explore': normal movement, drag look, and raycast targeting.
 * - 'focus': joystick & camera look are immediately zeroed/locked, and pointer taps/holds/drags
 *   are routed here so scenes and systems never register direct DOM pointer listeners.
 */
export class InputManager {
  private mode: InputMode = 'explore';
  private moveX = 0;
  private moveY = 0;
  private lookDeltaX = 0;
  private lookDeltaY = 0;

  // Focus gesture state (reused pre-allocated fields to avoid per-frame allocations)
  private focusPointerActive = false;
  private focusStartNdcX = 0;
  private focusStartNdcY = 0;
  private focusHoldSeconds = 0;
  private focusPullFired = false;
  private readonly pendingFocusGesture: FocusGesture = {
    kind: 'none',
    ndcX: 0,
    ndcY: 0,
  };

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
      eventBus.on('input:mode', ({ mode }) => {
        this.setMode(mode);
      }),
      eventBus.on('repair:reset', () => {
        this.resetFocusPointer();
        this.pendingFocusGesture.kind = 'none';
      }),
    );

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
  }

  public getMode(): InputMode {
    return this.mode;
  }

  public setMode(mode: InputMode): void {
    if (this.mode === mode) {
      return;
    }

    this.mode = mode;
    this.resetAll();
  }

  public setMove(x: number, y: number): void {
    if (this.mode !== 'explore') {
      return;
    }
    this.moveX = Math.max(-1, Math.min(1, x));
    this.moveY = Math.max(-1, Math.min(1, y));
  }

  public resetMove(): void {
    this.moveX = 0;
    this.moveY = 0;
  }

  public addLookDelta(dx: number, dy: number): void {
    if (this.mode !== 'explore') {
      return;
    }
    this.lookDeltaX += dx;
    this.lookDeltaY += dy;
  }

  public beginFocusPointer(ndcX: number, ndcY: number): void {
    if (this.mode !== 'focus') {
      return;
    }
    this.focusPointerActive = true;
    this.focusStartNdcX = ndcX;
    this.focusStartNdcY = ndcY;
    this.focusHoldSeconds = 0;
    this.focusPullFired = false;
  }

  public triggerFocusPull(): void {
    if (this.mode !== 'focus' || !this.focusPointerActive || this.focusPullFired) {
      return;
    }
    this.focusPullFired = true;
    this.pendingFocusGesture.kind = 'pull';
    this.pendingFocusGesture.ndcX = this.focusStartNdcX;
    this.pendingFocusGesture.ndcY = this.focusStartNdcY;
  }

  public endFocusPointer(ndcX: number, ndcY: number): void {
    if (this.mode !== 'focus' || !this.focusPointerActive) {
      this.resetFocusPointer();
      return;
    }

    const pullAlreadyFired = this.focusPullFired;
    const heldLongEnough = this.focusHoldSeconds >= FOCUS_HOLD_PULL_SECONDS;
    const startX = this.focusStartNdcX;
    const startY = this.focusStartNdcY;
    this.resetFocusPointer();

    if (pullAlreadyFired) {
      return;
    }

    if (heldLongEnough) {
      this.pendingFocusGesture.kind = 'pull';
      this.pendingFocusGesture.ndcX = startX;
      this.pendingFocusGesture.ndcY = startY;
      return;
    }

    this.pendingFocusGesture.kind = 'tap';
    this.pendingFocusGesture.ndcX = ndcX;
    this.pendingFocusGesture.ndcY = ndcY;
  }

  public cancelFocusPointer(): void {
    this.resetFocusPointer();
  }

  public tickFocusHold(dtSeconds: number): void {
    if (this.mode !== 'focus' || !this.focusPointerActive || this.focusPullFired) {
      return;
    }

    this.focusHoldSeconds += dtSeconds;
    if (this.focusHoldSeconds >= FOCUS_HOLD_PULL_SECONDS) {
      this.triggerFocusPull();
    }
  }

  /**
   * Copies the pending focus gesture into `out` and clears the pending slot.
   * Returns true if a gesture was consumed (zero allocations per frame).
   */
  public consumeFocusGesture(out: FocusGesture): boolean {
    if (this.pendingFocusGesture.kind === 'none') {
      out.kind = 'none';
      return false;
    }

    out.kind = this.pendingFocusGesture.kind;
    out.ndcX = this.pendingFocusGesture.ndcX;
    out.ndcY = this.pendingFocusGesture.ndcY;
    this.pendingFocusGesture.kind = 'none';
    return true;
  }

  public getMove(): MoveVector {
    if (this.mode !== 'explore') {
      return { x: 0, y: 0 };
    }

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
    if (this.mode !== 'explore') {
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;
      return { dx: 0, dy: 0 };
    }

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
    this.resetFocusPointer();
    this.pendingFocusGesture.kind = 'none';
  }

  private resetFocusPointer(): void {
    this.focusPointerActive = false;
    this.focusHoldSeconds = 0;
    this.focusPullFired = false;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.mode !== 'explore') {
      return;
    }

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
