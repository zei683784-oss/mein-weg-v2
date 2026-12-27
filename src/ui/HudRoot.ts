import type { EventBus, FocusTarget, InteractTarget } from '../core/EventBus';
import type { RepairJobState, StateStore } from '../core/StateStore';
import { PerfOverlay } from './PerfOverlay';

function formatClockMinutes(totalMinutes: number): string {
  const normalized = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function isDebugModeEnabled(): boolean {
  return new URLSearchParams(window.location.search).get('debug') === '1';
}

/**
 * Unified DOM HUD (RTL Arabic + <bdi> isolation, safe-area-inset aware, zero backdrop-filter).
 * Hosts status pills, PerfOverlay, sensitivity popover, contextual interact button,
 * Focus Back button, Nebenjob customer card (workbench Focus), part inspect hint,
 * temporary laptop overlay, toast feedback, center crosshair, and ?debug=1 reset button.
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
  private readonly debugResetButton: HTMLButtonElement | null;
  private readonly jobCard: HTMLElement;
  private readonly jobCustomerValue: HTMLElement;
  private readonly jobSourceValue: HTMLElement;
  private readonly jobSymptomValue: HTMLElement;
  private readonly jobRewardValue: HTMLElement;
  private readonly jobStepHint: HTMLElement;
  private readonly partHintChip: HTMLDivElement;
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
  private partHintTimerId: number | null = null;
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
    this.stageBadge.innerHTML = '<bdi>Step 1.4a</bdi>';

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

    // Compact Nebenjob customer card shown on workbench Focus (does not cover PC tower).
    this.jobCard = document.createElement('aside');
    this.jobCard.className = 'job-card';
    this.jobCard.setAttribute('aria-label', 'بطاقة مهمة شغل جانبي');
    this.jobCard.hidden = true;

    const jobTitle = document.createElement('div');
    jobTitle.className = 'job-card-title';
    jobTitle.innerHTML = 'شغل جانبي (<bdi>Nebenjob</bdi>)';

    const customerLine = document.createElement('div');
    customerLine.className = 'job-card-line';
    customerLine.append('الزبون: ');
    this.jobCustomerValue = document.createElement('bdi');
    customerLine.appendChild(this.jobCustomerValue);
    customerLine.append(' · ');
    this.jobSourceValue = document.createElement('bdi');
    customerLine.appendChild(this.jobSourceValue);

    const symptomLine = document.createElement('div');
    symptomLine.className = 'job-card-symptom';
    this.jobSymptomValue = document.createElement('span');
    symptomLine.appendChild(this.jobSymptomValue);

    const rewardLine = document.createElement('div');
    rewardLine.className = 'job-card-reward';
    rewardLine.append('الأجر المتوقع: ');
    this.jobRewardValue = document.createElement('bdi');
    rewardLine.appendChild(this.jobRewardValue);

    this.jobStepHint = document.createElement('div');
    this.jobStepHint.className = 'job-card-step';

    this.jobCard.append(
      jobTitle,
      customerLine,
      symptomLine,
      rewardLine,
      this.jobStepHint,
    );

    const rightStack = document.createElement('div');
    rightStack.className = 'hud-right-stack';
    rightStack.append(this.settingsPopover, this.jobCard);

    subRow.append(perfHost, rightStack);

    // Part inspection hint chip (Arabic + <bdi>)
    this.partHintChip = document.createElement('div');
    this.partHintChip.className = 'part-hint-chip';
    this.partHintChip.hidden = true;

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

    // Toast notification banner for non-focus interactions and repair feedback.
    this.toastBanner = document.createElement('div');
    this.toastBanner.className = 'hud-toast';
    this.toastBanner.hidden = true;

    // Contextual bottom-center interact button, Focus back button, and optional ?debug=1 reset.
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

    if (isDebugModeEnabled()) {
      this.debugResetButton = document.createElement('button');
      this.debugResetButton.type = 'button';
      this.debugResetButton.className = 'hud-action-btn hud-debug-btn';
      this.debugResetButton.setAttribute('data-hud-interactive', 'true');
      this.debugResetButton.textContent = 'إعادة المهمة';
      this.debugResetButton.hidden = true;
      this.debugResetButton.addEventListener('click', this.handleDebugResetClick);
      bottomDock.appendChild(this.debugResetButton);
    } else {
      this.debugResetButton = null;
    }

    // Subtle center crosshair dot for raycast aiming.
    this.reticle = document.createElement('div');
    this.reticle.className = 'hud-reticle';
    this.reticle.setAttribute('aria-hidden', 'true');

    this.root.append(
      topBar,
      subRow,
      this.partHintChip,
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

    this.syncRepairCard(this.stateStore.getState().activeRepair);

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
      this.stateStore.subscribe((next) => {
        this.syncRepairCard(next.activeRepair);
      }),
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
      this.eventBus.on('repair:hint', ({ label }) => {
        this.showPartHint(label);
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

  private syncRepairCard(job: RepairJobState | null): void {
    if (!job) {
      this.jobCustomerValue.textContent = '—';
      this.jobSourceValue.textContent = '—';
      this.jobSymptomValue.textContent = '';
      this.jobRewardValue.textContent = '—';
      this.jobStepHint.textContent = '';
      return;
    }

    this.jobCustomerValue.textContent = job.customerName;
    this.jobSourceValue.textContent = job.sourceLabel;
    this.jobSymptomValue.textContent = job.symptomHint;
    this.jobRewardValue.textContent = `${String(job.rewardEur)} €`;

    if (!job.coverOpen) {
      this.jobStepHint.textContent = 'المس الغطاء الجانبي لفتحه';
    } else if (!job.removedPart) {
      this.jobStepHint.textContent = 'المس قطعة لفحصها • اسحب أو اضغط مطوّلاً لفك العاطلة';
    } else {
      this.jobStepHint.innerHTML =
        'تم فك القطعة العاطلة على بساط <bdi>ESD</bdi> (التركيب في <bdi>1.4b</bdi>)';
    }
  }

  private syncInteractionUi(): void {
    const inFocus = this.currentFocus !== null;
    const inWorkbench = this.currentFocus === 'workbench';

    this.reticle.hidden = inFocus;
    this.reticle.classList.toggle(
      'hud-reticle-active',
      !inFocus && this.currentTarget !== null,
    );

    this.backButton.hidden = !inFocus;
    if (this.debugResetButton) {
      this.debugResetButton.hidden = !inWorkbench;
    }
    this.jobCard.hidden = !inWorkbench;
    this.laptopOverlay.hidden = this.currentFocus !== 'laptop';

    if (!inWorkbench) {
      this.partHintChip.hidden = true;
    }

    if (inFocus || !this.currentTarget) {
      this.interactButton.hidden = true;
      return;
    }

    this.interactButton.hidden = false;
    this.interactButton.textContent = this.currentTarget.label;
  }

  private showPartHint(label: string): void {
    if (this.partHintTimerId !== null) {
      window.clearTimeout(this.partHintTimerId);
    }

    this.partHintChip.textContent = label;
    this.partHintChip.hidden = false;

    this.partHintTimerId = window.setTimeout(() => {
      this.partHintChip.hidden = true;
      this.partHintTimerId = null;
    }, 3000);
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

  private readonly handleDebugResetClick = (): void => {
    this.eventBus.emit('repair:reset');
  };

  public dispose(): void {
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
      this.toastTimerId = null;
    }
    if (this.partHintTimerId !== null) {
      window.clearTimeout(this.partHintTimerId);
      this.partHintTimerId = null;
    }

    this.settingsButton.removeEventListener('click', this.handleSettingsToggle);
    this.perfToggleButton.removeEventListener('click', this.handlePerfToggle);
    this.fullscreenButton.removeEventListener('click', this.handleFullscreenClick);
    this.sensitivityInput.removeEventListener('input', this.handleSensitivityInput);
    this.interactButton.removeEventListener('click', this.handleInteractClick);
    this.backButton.removeEventListener('click', this.handleBackClick);
    this.debugResetButton?.removeEventListener('click', this.handleDebugResetClick);
    document.removeEventListener('fullscreenchange', this.onFullscreenChangeBound);
    this.perfOverlay.dispose();
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.root.remove();
  }
}
