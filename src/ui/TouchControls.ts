import type { EventBus } from '../core/EventBus';
import type { InputManager } from '../core/InputManager';
import type { StateStore } from '../core/StateStore';

const JOYSTICK_MAX_RADIUS = 46;
const JOYSTICK_DEAD_ZONE = 0.12;
const JOYSTICK_BASE_SIZE = 104;
const JOYSTICK_KNOB_SIZE = 44;
const FOCUS_PULL_DRAG_PX = 24;

/**
 * Multi-touch pointer layer writing exclusively into InputManager:
 * - In 'explore' mode: PUBG-style floating joystick (left) + drag-to-look (right).
 * - In 'focus' mode: forwards single-pointer tap, drag-pull, and press-and-hold gestures
 *   so 3D scenes and systems never listen to Pointer Events directly.
 */
export class TouchControls {
  private readonly surface: HTMLDivElement;
  private readonly joystickBase: HTMLDivElement;
  private readonly joystickKnob: HTMLDivElement;
  private readonly input: InputManager;
  private readonly unsubs: (() => void)[] = [];

  private movePointerId: number | null = null;
  private moveOriginX = 0;
  private moveOriginY = 0;

  private lookPointerId: number | null = null;
  private lastLookX = 0;
  private lastLookY = 0;
  private lookSensitivity: number;

  private focusPointerId: number | null = null;
  private focusStartX = 0;
  private focusStartY = 0;

  public constructor(
    mountTarget: HTMLElement,
    input: InputManager,
    eventBus: EventBus,
    stateStore: StateStore,
  ) {
    this.input = input;
    this.lookSensitivity = stateStore.getState().settings.lookSensitivity;

    this.surface = document.createElement('div');
    this.surface.className = 'touch-controls-layer';
    this.surface.setAttribute('aria-hidden', 'true');

    this.joystickBase = document.createElement('div');
    this.joystickBase.className = 'floating-joystick-base';
    this.joystickBase.hidden = true;

    this.joystickKnob = document.createElement('div');
    this.joystickKnob.className = 'floating-joystick-knob';
    this.joystickKnob.hidden = true;

    this.surface.append(this.joystickBase, this.joystickKnob);
    mountTarget.appendChild(this.surface);

    this.surface.addEventListener('pointerdown', this.handlePointerDown);
    this.surface.addEventListener('pointermove', this.handlePointerMove);
    this.surface.addEventListener('pointerup', this.handlePointerEnd);
    this.surface.addEventListener('pointercancel', this.handlePointerCancel);
    this.surface.addEventListener('lostpointercapture', this.handlePointerCancel);
    this.surface.addEventListener('contextmenu', this.handleContextMenu);

    this.unsubs.push(
      stateStore.select(
        (state) => state.settings.lookSensitivity,
        (sensitivity) => {
          this.lookSensitivity = sensitivity;
        },
      ),
      eventBus.on('app:visibility', ({ hidden }) => {
        if (hidden) {
          this.resetAllPointers();
        }
      }),
      eventBus.on('input:reset', () => {
        this.resetAllPointers();
      }),
      eventBus.on('input:mode', () => {
        this.resetAllPointers();
      }),
    );
  }

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (
      event.target instanceof Element &&
      event.target.closest('button, input, [data-hud-interactive]')
    ) {
      return;
    }

    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    const rect = this.surface.getBoundingClientRect();

    // Focus mode: route single pointer gestures through InputManager only.
    if (this.input.getMode() === 'focus') {
      if (this.focusPointerId !== null) {
        return;
      }
      event.preventDefault();
      this.focusPointerId = event.pointerId;
      this.focusStartX = event.clientX;
      this.focusStartY = event.clientY;
      this.capturePointer(event.pointerId);
      const ndcX = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ndcY = -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      this.input.beginFocusPointer(ndcX, ndcY);
      return;
    }

    const isPhysicalLeftHalf = event.clientX < rect.left + rect.width / 2;

    if (isPhysicalLeftHalf && this.movePointerId === null) {
      event.preventDefault();
      this.movePointerId = event.pointerId;
      this.moveOriginX = event.clientX;
      this.moveOriginY = event.clientY;
      this.capturePointer(event.pointerId);
      this.showJoystickAt(event.clientX, event.clientY, 0, 0);
      this.input.resetMove();
      return;
    }

    if (!isPhysicalLeftHalf && this.lookPointerId === null) {
      event.preventDefault();
      this.lookPointerId = event.pointerId;
      this.lastLookX = event.clientX;
      this.lastLookY = event.clientY;
      this.capturePointer(event.pointerId);
    }
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerId === this.focusPointerId) {
      event.preventDefault();
      const dist = Math.hypot(
        event.clientX - this.focusStartX,
        event.clientY - this.focusStartY,
      );
      if (dist >= FOCUS_PULL_DRAG_PX) {
        this.input.triggerFocusPull();
      }
      return;
    }

    if (event.pointerId === this.movePointerId) {
      event.preventDefault();
      const rawDx = event.clientX - this.moveOriginX;
      const rawDy = event.clientY - this.moveOriginY;
      const dist = Math.hypot(rawDx, rawDy);

      let clampedX = rawDx;
      let clampedY = rawDy;
      if (dist > JOYSTICK_MAX_RADIUS) {
        const scale = JOYSTICK_MAX_RADIUS / dist;
        clampedX *= scale;
        clampedY *= scale;
      }

      this.showJoystickAt(this.moveOriginX, this.moveOriginY, clampedX, clampedY);

      const normDist = Math.min(1, dist / JOYSTICK_MAX_RADIUS);
      if (normDist < JOYSTICK_DEAD_ZONE) {
        this.input.resetMove();
        return;
      }

      const scaledMag = (normDist - JOYSTICK_DEAD_ZONE) / (1 - JOYSTICK_DEAD_ZONE);
      const dirX = dist > 0 ? rawDx / dist : 0;
      const dirY = dist > 0 ? rawDy / dist : 0;
      this.input.setMove(dirX * scaledMag, -dirY * scaledMag);
      return;
    }

    if (event.pointerId === this.lookPointerId) {
      event.preventDefault();
      const dx = event.clientX - this.lastLookX;
      const dy = event.clientY - this.lastLookY;
      this.lastLookX = event.clientX;
      this.lastLookY = event.clientY;

      this.input.addLookDelta(dx * this.lookSensitivity, dy * this.lookSensitivity);
    }
  };

  private readonly handlePointerEnd = (event: PointerEvent): void => {
    if (event.pointerId === this.focusPointerId) {
      const rect = this.surface.getBoundingClientRect();
      const ndcX = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ndcY = -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      this.focusPointerId = null;
      this.input.endFocusPointer(ndcX, ndcY);
      return;
    }

    if (event.pointerId === this.movePointerId) {
      this.movePointerId = null;
      this.hideJoystick();
      this.input.resetMove();
      return;
    }

    if (event.pointerId === this.lookPointerId) {
      this.lookPointerId = null;
    }
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === this.focusPointerId) {
      this.focusPointerId = null;
      this.input.cancelFocusPointer();
      return;
    }

    this.handlePointerEnd(event);
  };

  private capturePointer(pointerId: number): void {
    try {
      this.surface.setPointerCapture(pointerId);
    } catch {
      // Synthetic or cancelled pointers may reject capture safely.
    }
  }

  private showJoystickAt(
    originX: number,
    originY: number,
    knobOffsetX: number,
    knobOffsetY: number,
  ): void {
    this.joystickBase.hidden = false;
    this.joystickKnob.hidden = false;

    const baseX = originX - JOYSTICK_BASE_SIZE / 2;
    const baseY = originY - JOYSTICK_BASE_SIZE / 2;
    this.joystickBase.style.transform = `translate3d(${String(baseX)}px, ${String(baseY)}px, 0)`;

    const knobX = originX + knobOffsetX - JOYSTICK_KNOB_SIZE / 2;
    const knobY = originY + knobOffsetY - JOYSTICK_KNOB_SIZE / 2;
    this.joystickKnob.style.transform = `translate3d(${String(knobX)}px, ${String(knobY)}px, 0)`;
  }

  private hideJoystick(): void {
    this.joystickBase.hidden = true;
    this.joystickKnob.hidden = true;
  }

  private resetAllPointers(): void {
    this.movePointerId = null;
    this.lookPointerId = null;
    this.focusPointerId = null;
    this.hideJoystick();
    this.input.resetAll();
  }

  public dispose(): void {
    this.resetAllPointers();
    this.surface.removeEventListener('pointerdown', this.handlePointerDown);
    this.surface.removeEventListener('pointermove', this.handlePointerMove);
    this.surface.removeEventListener('pointerup', this.handlePointerEnd);
    this.surface.removeEventListener('pointercancel', this.handlePointerCancel);
    this.surface.removeEventListener('lostpointercapture', this.handlePointerCancel);
    this.surface.removeEventListener('contextmenu', this.handleContextMenu);

    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.surface.remove();
  }
}
