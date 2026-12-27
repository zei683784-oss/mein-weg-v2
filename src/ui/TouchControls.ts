import type { EventBus } from '../core/EventBus';
import type { InputManager } from '../core/InputManager';
import type { StateStore } from '../core/StateStore';

const JOYSTICK_MAX_RADIUS = 46;
const JOYSTICK_DEAD_ZONE = 0.12;
const JOYSTICK_BASE_SIZE = 104;
const JOYSTICK_KNOB_SIZE = 44;

/**
 * PUBG-style multi-touch input layer using Pointer Events with independent pointerId tracking:
 * - Left physical half: Floating Joystick (appears at touch origin, hides on release)
 * - Right physical half: Drag-to-Look with sensitivity from StateStore
 * Writes exclusively to InputManager; resets immediately on cancel/leave/background.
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
    this.surface.addEventListener('pointercancel', this.handlePointerEnd);
    this.surface.addEventListener('lostpointercapture', this.handlePointerEnd);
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
      eventBus.on('input:mode', ({ mode }) => {
        if (mode !== 'explore') {
          this.resetAllPointers();
        }
      }),
    );
  }

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    // Ignore touch input entirely while in Focus mode.
    if (this.input.getMode() !== 'explore') {
      return;
    }

    // Ignore touches that originate on HUD interactive controls.
    if (
      event.target instanceof Element &&
      event.target.closest('button, input, [data-hud-interactive]')
    ) {
      return;
    }

    // Only react to primary mouse button or any touch/pen pointer.
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    const rect = this.surface.getBoundingClientRect();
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

      // Rescale past dead zone so movement ramps smoothly from 0 to 1.
      const scaledMag = (normDist - JOYSTICK_DEAD_ZONE) / (1 - JOYSTICK_DEAD_ZONE);
      const dirX = dist > 0 ? rawDx / dist : 0;
      const dirY = dist > 0 ? rawDy / dist : 0;
      // Invert Y: dragging upward produces positive forward movement.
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
    this.hideJoystick();
    this.input.resetAll();
  }

  public dispose(): void {
    this.resetAllPointers();
    this.surface.removeEventListener('pointerdown', this.handlePointerDown);
    this.surface.removeEventListener('pointermove', this.handlePointerMove);
    this.surface.removeEventListener('pointerup', this.handlePointerEnd);
    this.surface.removeEventListener('pointercancel', this.handlePointerEnd);
    this.surface.removeEventListener('lostpointercapture', this.handlePointerEnd);
    this.surface.removeEventListener('contextmenu', this.handleContextMenu);

    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.surface.remove();
  }
}
