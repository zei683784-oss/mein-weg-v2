import type { EventBus } from '../core/EventBus';
import type { StateStore } from '../core/StateStore';
import { PerfOverlay } from './PerfOverlay';

function formatClockMinutes(totalMinutes: number): string {
  const normalized = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/**
 * Unified DOM HUD (RTL Arabic + <bdi> isolation, safe-area-inset aware, zero backdrop-filter).
 * Never blocks touch zones except directly on compact buttons and open popovers.
 */
export class HudRoot {
  private readonly root: HTMLDivElement;
  private readonly moneyValue: HTMLElement;
  private readonly dayValue: HTMLElement;
  private readonly timeValue: HTMLElement;
  private readonly perfToggleButton: HTMLButtonElement;
  private readonly fullscreenButton: HTMLButtonElement;
  private readonly settingsButton: HTMLButtonElement;
  private readonly settingsPopover: HTMLDivElement;
  private readonly sensitivityInput: HTMLInputElement;
  private readonly sensitivityValue: HTMLElement;
  private readonly perfOverlay: PerfOverlay;
  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly unsubs: (() => void)[] = [];
  private readonly onFullscreenChangeBound: () => void;

  public constructor(
    mountTarget: HTMLElement,
    eventBus: EventBus,
    stateStore: StateStore,
  ) {
    this.eventBus = eventBus;
    this.stateStore = stateStore;

    this.root = document.createElement('div');
    this.root.className = 'hud-overlay';

    const topBar = document.createElement('header');
    topBar.className = 'hud-top-bar';

    const statusGroup = document.createElement('div');
    statusGroup.className = 'hud-status-group';

    const moneyPill = document.createElement('div');
    moneyPill.className = 'hud-pill hud-pill-money';
    this.moneyValue = document.createElement('bdi');
    moneyPill.appendChild(this.moneyValue);

    const dayPill = document.createElement('div');
    dayPill.className = 'hud-pill';
    dayPill.append('اليوم ');
    this.dayValue = document.createElement('bdi');
    dayPill.appendChild(this.dayValue);

    const timePill = document.createElement('div');
    timePill.className = 'hud-pill';
    this.timeValue = document.createElement('bdi');
    timePill.appendChild(this.timeValue);

    const stageBadge = document.createElement('div');
    stageBadge.className = 'hud-pill hud-pill-muted';
    stageBadge.innerHTML = '<bdi>Step 1.2</bdi>';

    statusGroup.append(moneyPill, dayPill, timePill, stageBadge);

    const controlsGroup = document.createElement('div');
    controlsGroup.className = 'hud-controls-group';

    this.settingsButton = document.createElement('button');
    this.settingsButton.type = 'button';
    this.settingsButton.className = 'hud-btn';
    this.settingsButton.setAttribute('data-hud-interactive', 'true');
    this.settingsButton.textContent = 'الحساسية';
    this.settingsButton.addEventListener('click', this.handleSettingsToggle);

    this.perfToggleButton = document.createElement('button');
    this.perfToggleButton.type = 'button';
    this.perfToggleButton.className = 'hud-btn';
    this.perfToggleButton.setAttribute('data-hud-interactive', 'true');
    this.perfToggleButton.setAttribute('aria-label', 'إظهار أو إخفاء لوحة الأداء');
    this.perfToggleButton.addEventListener('click', this.handlePerfToggle);

    this.fullscreenButton = document.createElement('button');
    this.fullscreenButton.type = 'button';
    this.fullscreenButton.className = 'hud-btn';
    this.fullscreenButton.setAttribute('data-hud-interactive', 'true');
    this.fullscreenButton.setAttribute('aria-label', 'تبديل وضع ملء الشاشة');
    this.fullscreenButton.addEventListener('click', this.handleFullscreenClick);

    controlsGroup.append(
      this.settingsButton,
      this.perfToggleButton,
      this.fullscreenButton,
    );

    topBar.append(statusGroup, controlsGroup);

    const subRow = document.createElement('div');
    subRow.className = 'hud-sub-row';

    this.settingsPopover = document.createElement('div');
    this.settingsPopover.className = 'hud-popover';
    this.settingsPopover.setAttribute('data-hud-interactive', 'true');
    this.settingsPopover.hidden = true;

    const sensLabelRow = document.createElement('div');
    sensLabelRow.className = 'hud-popover-row';
    const sensLabel = document.createElement('label');
    sensLabel.htmlFor = 'look-sensitivity-slider';
    sensLabel.textContent = 'حساسية الكاميرا';
    this.sensitivityValue = document.createElement('bdi');
    this.sensitivityValue.className = 'perf-value';
    sensLabelRow.append(sensLabel, this.sensitivityValue);

    this.sensitivityInput = document.createElement('input');
    this.sensitivityInput.id = 'look-sensitivity-slider';
    this.sensitivityInput.type = 'range';
    this.sensitivityInput.min = '1';
    this.sensitivityInput.max = '10';
    this.sensitivityInput.step = '0.5';
    this.sensitivityInput.className = 'hud-slider';
    this.sensitivityInput.addEventListener('input', this.handleSensitivityInput);

    this.settingsPopover.append(sensLabelRow, this.sensitivityInput);

    const perfHost = document.createElement('div');
    perfHost.className = 'hud-perf-host';
    this.perfOverlay = new PerfOverlay(perfHost, eventBus, stateStore);

    subRow.append(perfHost, this.settingsPopover);

    // Subtle bottom center reticle dot for first-person spatial grounding.
    const reticle = document.createElement('div');
    reticle.className = 'hud-reticle';
    reticle.setAttribute('aria-hidden', 'true');

    this.root.append(topBar, subRow, reticle);
    mountTarget.appendChild(this.root);

    this.onFullscreenChangeBound = (): void => {
      this.syncFullscreenLabel();
    };
    document.addEventListener('fullscreenchange', this.onFullscreenChangeBound);
    this.syncFullscreenLabel();

    this.unsubs.push(
      this.stateStore.select(
        (state) => state.moneyEur,
        (money) => {
          this.moneyValue.textContent = `${String(money)} €`;
        },
      ),
      this.stateStore.select(
        (state) => state.day,
        (day) => {
          this.dayValue.textContent = String(day);
        },
      ),
      this.stateStore.select(
        (state) => state.timeMinutes,
        (minutes) => {
          this.timeValue.textContent = formatClockMinutes(minutes);
        },
      ),
      this.stateStore.select(
        (state) => state.settings.showPerfOverlay,
        (visible) => {
          this.perfToggleButton.textContent = visible ? 'إخفاء الأداء' : 'الأداء';
        },
      ),
      this.stateStore.select(
        (state) => state.settings.lookSensitivity,
        (sensitivity) => {
          const uiVal = Math.round(sensitivity * 1000 * 10) / 10;
          this.sensitivityInput.value = String(uiVal);
          this.sensitivityValue.textContent = uiVal.toFixed(1);
        },
      ),
      this.eventBus.on('fullscreen:toggle', () => {
        this.toggleFullscreen();
      }),
    );
  }

  private syncFullscreenLabel(): void {
    const isFullscreen = document.fullscreenElement !== null;
    this.fullscreenButton.innerHTML = isFullscreen
      ? 'إنهاء <bdi>FS</bdi>'
      : '<bdi>Fullscreen</bdi>';
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement !== null) {
      document.exitFullscreen().catch((error: unknown) => {
        console.warn('Exit fullscreen rejected:', error);
      });
      return;
    }

    const target = document.documentElement;
    if (typeof target.requestFullscreen === 'function') {
      target.requestFullscreen({ navigationUI: 'hide' }).catch((error: unknown) => {
        console.warn('Fullscreen request rejected:', error);
      });
    }
  }

  private readonly handleSettingsToggle = (): void => {
    this.settingsPopover.hidden = !this.settingsPopover.hidden;
  };

  private readonly handleSensitivityInput = (): void => {
    const parsed = Number.parseFloat(this.sensitivityInput.value);
    if (Number.isFinite(parsed)) {
      this.stateStore.setLookSensitivity(parsed / 1000);
    }
  };

  private readonly handlePerfToggle = (): void => {
    this.eventBus.emit('perf:toggle');
  };

  private readonly handleFullscreenClick = (): void => {
    this.eventBus.emit('fullscreen:toggle');
  };

  public dispose(): void {
    this.settingsButton.removeEventListener('click', this.handleSettingsToggle);
    this.perfToggleButton.removeEventListener('click', this.handlePerfToggle);
    this.fullscreenButton.removeEventListener('click', this.handleFullscreenClick);
    this.sensitivityInput.removeEventListener('input', this.handleSensitivityInput);
    document.removeEventListener('fullscreenchange', this.onFullscreenChangeBound);
    this.perfOverlay.dispose();
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.root.remove();
  }
}
