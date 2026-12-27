import type { EventBus, FocusTarget, InteractTarget } from '../core/EventBus';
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
 * Hosts status pills, PerfOverlay, sensitivity popover, contextual interact button,
 * Focus Back button, temporary laptop overlay, toast feedback, and center crosshair.
 */
export class HudRoot {
  private readonly root: HTMLDivElement;
  private readonly moneyValue: HTMLElement;
  private readonly dayValue: HTMLElement;
  private readonly timeValue: HTMLElement;
  private readonly stageBadge: HTMLDivElement;
  private readonly perfToggleButton: HTMLButtonElement;
  private readonly fullscreenButton: HTMLButtonElement;
  private readonly settingsButton: HTMLButtonElement;
  private readonly settingsPopover: HTMLDivElement;
  private readonly sensitivityInput: HTMLInputElement;
  private readonly sensitivityValue: HTMLElement;
  private readonly interactButton: HTMLButtonElement;
  private readonly backButton: HTMLButtonElement;
  private readonly laptopOverlay: HTMLElement;
  private readonly laptopMoneyValue: HTMLElement;
  private readonly laptopDayValue: HTMLElement;
  private readonly laptopTimeValue: HTMLElement;
  private readonly toastBanner: HTMLDivElement;
  private readonly reticle: HTMLDivElement;
  private readonly perfOverlay: PerfOverlay;
  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly unsubs: (() => void)[] = [];
  private readonly onFullscreenChangeBound: () => void;

  private toastTimerId: number | null = null;
  private currentFocus: FocusTarget | null = null;
  private currentTarget: InteractTarget | null = null;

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

    this.stageBadge = document.createElement('div');
    this.stageBadge.className = 'hud-pill hud-pill-muted';
    this.stageBadge.innerHTML = '<bdi>Step 1.3</bdi>';

    statusGroup.append(moneyPill, dayPill, timePill, this.stageBadge);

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

    // Temporary crisp Arabic overlay centered above the 3D laptop screen in Focus mode.
    this.laptopOverlay = document.createElement('section');
    this.laptopOverlay.className = 'laptop-overlay';
    this.laptopOverlay.setAttribute('data-hud-interactive', 'true');
    this.laptopOverlay.setAttribute('aria-label', 'شاشة اللابتوب');
    this.laptopOverlay.hidden = true;

    const laptopHeader = document.createElement('div');
    laptopHeader.className = 'laptop-overlay-header';
    laptopHeader.innerHTML = 'لوحة الطالب — <bdi>MeinWeg OS</bdi>';

    const laptopGrid = document.createElement('div');
    laptopGrid.className = 'laptop-overlay-grid';

    const cardMoney = this.createLaptopMetric('الرصيد الحالي');
    this.laptopMoneyValue = cardMoney.value;
    cardMoney.value.classList.add('perf-ok');

    const cardDay = this.createLaptopMetric('اليوم');
    this.laptopDayValue = cardDay.value;

    const cardTime = this.createLaptopMetric('الساعة');
    this.laptopTimeValue = cardTime.value;

    laptopGrid.append(cardMoney.card, cardDay.card, cardTime.card);

    const laptopNote = document.createElement('p');
    laptopNote.className = 'laptop-overlay-note';
    laptopNote.innerHTML =
      'متجر قطع الغيار وطلبات <bdi>DHL</bdi> والفواتير الألمانية (<bdi>Miete / GEZ / SCHUFA</bdi>) ستتوفر في <bdi>Milestone 2</bdi>.';

    this.laptopOverlay.append(laptopHeader, laptopGrid, laptopNote);

    // Toast notification banner for non-focus interactions (bed / door).
    this.toastBanner = document.createElement('div');
    this.toastBanner.className = 'hud-toast';
    this.toastBanner.hidden = true;

    // Contextual bottom-center interact button & Focus back button.
    const bottomDock = document.createElement('div');
    bottomDock.className = 'hud-bottom-dock';

    this.interactButton = document.createElement('button');
    this.interactButton.type = 'button';
    this.interactButton.className = 'hud-action-btn';
    this.interactButton.setAttribute('data-hud-interactive', 'true');
    this.interactButton.hidden = true;
    this.interactButton.addEventListener('click', this.handleInteractClick);

    this.backButton = document.createElement('button');
    this.backButton.type = 'button';
    this.backButton.className = 'hud-action-btn hud-back-btn';
    this.backButton.setAttribute('data-hud-interactive', 'true');
    this.backButton.textContent = 'رجوع';
    this.backButton.hidden = true;
    this.backButton.addEventListener('click', this.handleBackClick);

    bottomDock.append(this.interactButton, this.backButton);

    // Subtle center crosshair dot for raycast aiming.
    this.reticle = document.createElement('div');
    this.reticle.className = 'hud-reticle';
    this.reticle.setAttribute('aria-hidden', 'true');

    this.root.append(
      topBar,
      subRow,
      this.laptopOverlay,
      this.toastBanner,
      bottomDock,
      this.reticle,
    );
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
          const text = `${String(money)} €`;
          this.moneyValue.textContent = text;
          this.laptopMoneyValue.textContent = text;
        },
      ),
      this.stateStore.select(
        (state) => state.day,
        (day) => {
          const dayText = String(day);
          this.dayValue.textContent = dayText;
          this.laptopDayValue.textContent = `اليوم ${dayText}`;
        },
      ),
      this.stateStore.select(
        (state) => state.timeMinutes,
        (minutes) => {
          const clock = formatClockMinutes(minutes);
          this.timeValue.textContent = clock;
          this.laptopTimeValue.textContent = clock;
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
      this.eventBus.on('interact:target', ({ target }) => {
        this.currentTarget = target;
        this.syncInteractionUi();
      }),
      this.eventBus.on('focus:changed', ({ target }) => {
        this.currentFocus = target;
        this.syncInteractionUi();
      }),
      this.eventBus.on('hud:toast', ({ message }) => {
        this.showToast(message);
      }),
    );
  }

  private createLaptopMetric(labelText: string): {
    readonly card: HTMLDivElement;
    readonly value: HTMLElement;
  } {
    const card = document.createElement('div');
    card.className = 'laptop-metric-card';

    const label = document.createElement('span');
    label.className = 'laptop-metric-label';
    label.textContent = labelText;

    const value = document.createElement('bdi');
    value.className = 'laptop-metric-value';

    card.append(label, value);
    return { card, value };
  }

  private syncInteractionUi(): void {
    const inFocus = this.currentFocus !== null;

    this.reticle.hidden = inFocus;
    this.reticle.classList.toggle(
      'hud-reticle-active',
      !inFocus && this.currentTarget !== null,
    );

    this.backButton.hidden = !inFocus;
    this.laptopOverlay.hidden = this.currentFocus !== 'laptop';

    if (inFocus || !this.currentTarget) {
      this.interactButton.hidden = true;
      return;
    }

    this.interactButton.hidden = false;
    this.interactButton.textContent = this.currentTarget.label;
  }

  private showToast(message: string): void {
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
    }

    this.toastBanner.textContent = message;
    this.toastBanner.hidden = false;

    this.toastTimerId = window.setTimeout(() => {
      this.toastBanner.hidden = true;
      this.toastTimerId = null;
    }, 2400);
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

  private readonly handleInteractClick = (): void => {
    this.eventBus.emit('interact:trigger');
  };

  private readonly handleBackClick = (): void => {
    this.eventBus.emit('focus:exit');
  };

  public dispose(): void {
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
      this.toastTimerId = null;
    }

    this.settingsButton.removeEventListener('click', this.handleSettingsToggle);
    this.perfToggleButton.removeEventListener('click', this.handlePerfToggle);
    this.fullscreenButton.removeEventListener('click', this.handleFullscreenClick);
    this.sensitivityInput.removeEventListener('input', this.handleSensitivityInput);
    this.interactButton.removeEventListener('click', this.handleInteractClick);
    this.backButton.removeEventListener('click', this.handleBackClick);
    document.removeEventListener('fullscreenchange', this.onFullscreenChangeBound);
    this.perfOverlay.dispose();
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.root.remove();
  }
}
