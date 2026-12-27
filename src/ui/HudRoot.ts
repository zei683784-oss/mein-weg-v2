import type { EventBus, FocusTarget, InteractTarget } from '../core/EventBus';
import type { RepairJobState, StateStore } from '../core/StateStore';
import { STEP_15_STRINGS } from '../data/strings';
import { PerfOverlay } from './PerfOverlay';
import { TagesberichtModal } from './TagesberichtModal';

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
 * Hosts status pills, PerfOverlay, sensitivity popover, compact expandable Nebenjob chip,
 * part inspect hint, flying € payout feedback, Focus Back button, laptop overlay, toast,
 * crosshair, sleep fade, Tagesbericht sheet, and ?debug=1 test controls.
 */
export class HudRoot {
  private readonly root: HTMLDivElement;
  private readonly sleepFadeOverlay: HTMLDivElement;
  private readonly tagesberichtModal: TagesberichtModal;
  private readonly moneyPill: HTMLDivElement;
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
  private readonly resetButton: HTMLButtonElement;
  private readonly debugHitboxesButton: HTMLButtonElement | null;
  private readonly debugStatusBadge: HTMLDivElement | null;
  private readonly debugStoryButton: HTMLButtonElement | null;
  private readonly debugNextJobButton: HTMLButtonElement | null;
  private readonly debugClearSaveButton: HTMLButtonElement | null;
  private hitboxesShown = false;
  private lastDebugHit = 'none';
  private readonly jobChip: HTMLButtonElement;
  private readonly jobChipSummary: HTMLSpanElement;
  private readonly jobChipDetails: HTMLDivElement;
  private readonly jobCustomerValue: HTMLElement;
  private readonly jobSourceValue: HTMLElement;
  private readonly jobRewardValue: HTMLElement;
  private readonly jobSymptomValue: HTMLElement;
  private readonly jobStepHint: HTMLElement;
  private readonly partHintChip: HTMLDivElement;
  private readonly payoutFxLayer: HTMLDivElement;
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
  private moneyPulseTimerId: number | null = null;
  private fxCleanupTimerId: number | null = null;
  private currentFocus: FocusTarget | null = null;
  private currentTarget: InteractTarget | null = null;
  private jobChipExpanded = false;
  private lastKnownMoneyEur: number;

  public constructor(
    mountTarget: HTMLElement,
    eventBus: EventBus,
    stateStore: StateStore,
  ) {
    this.eventBus = eventBus;
    this.stateStore = stateStore;
    this.lastKnownMoneyEur = stateStore.getState().moneyEur;

    this.root = document.createElement('div');
    this.root.className = 'hud-overlay';

    const topBar = document.createElement('header');
    topBar.className = 'hud-top-bar';

    const statusGroup = document.createElement('div');
    statusGroup.className = 'hud-status-group';

    this.moneyPill = document.createElement('div');
    this.moneyPill.className = 'hud-pill hud-pill-money';
    this.moneyValue = document.createElement('bdi');
    this.moneyPill.appendChild(this.moneyValue);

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
    this.stageBadge.innerHTML = '<bdi>Step 1.5c</bdi>';

    statusGroup.append(this.moneyPill, dayPill, timePill, this.stageBadge);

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

    // Compact expandable Nebenjob chip (max ~30% width in landscape; tap to expand/collapse)
    this.jobChip = document.createElement('button');
    this.jobChip.type = 'button';
    this.jobChip.className = 'job-chip';
    this.jobChip.setAttribute('data-hud-interactive', 'true');
    this.jobChip.setAttribute('aria-expanded', 'false');
    this.jobChip.hidden = true;
    this.jobChip.addEventListener('click', this.handleJobChipToggle);

    this.jobChipSummary = document.createElement('span');
    this.jobChipSummary.className = 'job-chip-summary';

    this.jobCustomerValue = document.createElement('bdi');
    this.jobSourceValue = document.createElement('bdi');
    this.jobRewardValue = document.createElement('bdi');
    this.jobRewardValue.className = 'job-chip-reward';

    const dot1 = document.createElement('span');
    dot1.textContent = ' · ';
    const dot2 = document.createElement('span');
    dot2.textContent = ' · ';
    this.jobChipSummary.append(
      this.jobCustomerValue,
      dot1,
      this.jobSourceValue,
      dot2,
      this.jobRewardValue,
    );

    this.jobChipDetails = document.createElement('div');
    this.jobChipDetails.className = 'job-chip-details';
    this.jobChipDetails.hidden = true;

    const jobTag = document.createElement('div');
    jobTag.className = 'job-card-title';
    jobTag.innerHTML = 'شغل جانبي (<bdi>Nebenjob</bdi>)';

    this.jobSymptomValue = document.createElement('div');
    this.jobSymptomValue.className = 'job-card-symptom';

    this.jobStepHint = document.createElement('div');
    this.jobStepHint.className = 'job-card-step';

    this.jobChipDetails.append(jobTag, this.jobSymptomValue, this.jobStepHint);
    this.jobChip.append(this.jobChipSummary, this.jobChipDetails);

    const rightStack = document.createElement('div');
    rightStack.className = 'hud-right-stack';
    rightStack.append(this.settingsPopover, this.jobChip);

    subRow.append(perfHost, rightStack);

    // Part / spare inspection hint chip (Arabic + <bdi>)
    this.partHintChip = document.createElement('div');
    this.partHintChip.className = 'part-hint-chip';
    this.partHintChip.hidden = true;

    // Lightweight CSS layer for flying € payout feedback
    this.payoutFxLayer = document.createElement('div');
    this.payoutFxLayer.className = 'payout-fx-layer';
    this.payoutFxLayer.setAttribute('aria-hidden', 'true');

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

    this.toastBanner = document.createElement('div');
    this.toastBanner.className = 'hud-toast';
    this.toastBanner.hidden = true;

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

    this.resetButton = document.createElement('button');
    this.resetButton.type = 'button';
    this.resetButton.className = 'hud-action-btn hud-reset-btn';
    this.resetButton.setAttribute('data-hud-interactive', 'true');
    this.resetButton.textContent = 'إعادة المهمة';
    this.resetButton.hidden = true;
    this.resetButton.addEventListener('click', this.handleResetClick);

    bottomDock.append(this.interactButton, this.backButton, this.resetButton);

    if (isDebugModeEnabled()) {
      this.debugHitboxesButton = document.createElement('button');
      this.debugHitboxesButton.type = 'button';
      this.debugHitboxesButton.className = 'hud-action-btn hud-debug-hitboxes-btn';
      this.debugHitboxesButton.setAttribute('data-hud-interactive', 'true');
      this.debugHitboxesButton.textContent = STEP_15_STRINGS.debugShowHitboxesButton;
      this.debugHitboxesButton.hidden = true;
      this.debugHitboxesButton.addEventListener('click', this.handleDebugHitboxesClick);

      this.debugStatusBadge = document.createElement('div');
      this.debugStatusBadge.className = 'hud-debug-status';
      this.debugStatusBadge.hidden = true;

      this.debugStoryButton = document.createElement('button');
      this.debugStoryButton.type = 'button';
      this.debugStoryButton.className = 'hud-action-btn hud-debug-story-btn';
      this.debugStoryButton.setAttribute('data-hud-interactive', 'true');
      this.debugStoryButton.addEventListener('click', this.handleDebugStoryClick);

      this.debugNextJobButton = document.createElement('button');
      this.debugNextJobButton.type = 'button';
      this.debugNextJobButton.className = 'hud-action-btn hud-debug-next-btn';
      this.debugNextJobButton.setAttribute('data-hud-interactive', 'true');
      this.debugNextJobButton.textContent = 'زبون جديد';
      this.debugNextJobButton.addEventListener('click', this.handleDebugNextJobClick);

      this.debugClearSaveButton = document.createElement('button');
      this.debugClearSaveButton.type = 'button';
      this.debugClearSaveButton.className = 'hud-action-btn hud-debug-save-btn';
      this.debugClearSaveButton.setAttribute('data-hud-interactive', 'true');
      this.debugClearSaveButton.textContent = STEP_15_STRINGS.debugClearSaveButton;
      this.debugClearSaveButton.addEventListener('click', this.handleDebugClearSaveClick);

      bottomDock.append(
        this.debugHitboxesButton,
        this.debugStatusBadge,
        this.debugStoryButton,
        this.debugNextJobButton,
        this.debugClearSaveButton,
      );
    } else {
      this.debugHitboxesButton = null;
      this.debugStatusBadge = null;
      this.debugStoryButton = null;
      this.debugNextJobButton = null;
      this.debugClearSaveButton = null;
    }

    this.reticle = document.createElement('div');
    this.reticle.className = 'hud-reticle';
    this.reticle.setAttribute('aria-hidden', 'true');

    this.root.append(
      topBar,
      subRow,
      this.partHintChip,
      this.payoutFxLayer,
      this.laptopOverlay,
      this.toastBanner,
      bottomDock,
      this.reticle,
    );
    mountTarget.appendChild(this.root);

    this.tagesberichtModal = new TagesberichtModal(mountTarget, eventBus, stateStore);

    this.sleepFadeOverlay = document.createElement('div');
    this.sleepFadeOverlay.className = 'sleep-fade-overlay';
    this.sleepFadeOverlay.setAttribute('aria-hidden', 'true');
    const fadeLabel = document.createElement('span');
    fadeLabel.className = 'sleep-fade-label';
    fadeLabel.textContent = STEP_15_STRINGS.sleepTransitionLabel;
    this.sleepFadeOverlay.appendChild(fadeLabel);
    mountTarget.appendChild(this.sleepFadeOverlay);

    this.onFullscreenChangeBound = (): void => {
      this.syncFullscreenLabel();
    };
    document.addEventListener('fullscreenchange', this.onFullscreenChangeBound);
    this.syncFullscreenLabel();

    this.syncRepairCard(this.stateStore.getState().activeRepair);
    this.syncDebugStoryLabel(this.stateStore.getState().story.nebenjobUnlocked);

    this.unsubs.push(
      this.stateStore.select(
        (state) => state.moneyEur,
        (money) => {
          const text = `${String(money)} €`;
          this.moneyValue.textContent = text;
          this.laptopMoneyValue.textContent = text;
          if (money > this.lastKnownMoneyEur) {
            this.triggerPayoutCelebration();
          }
          this.lastKnownMoneyEur = money;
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
        (state) => state.story.nebenjobUnlocked,
        (unlocked) => {
          this.syncDebugStoryLabel(unlocked);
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
        this.syncInteractionUi();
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
        if (target !== 'workbench') {
          this.jobChipExpanded = false;
          this.jobChipDetails.hidden = true;
          this.jobChip.setAttribute('aria-expanded', 'false');
        }
        this.syncInteractionUi();
      }),
      this.eventBus.on('hud:toast', ({ message }) => {
        this.showToast(message);
      }),
      this.eventBus.on('repair:hint', ({ label }) => {
        this.showPartHint(label);
      }),
      this.eventBus.on('repair:reset', () => {
        this.clearPartHint();
        this.lastDebugHit = 'reset';
        this.syncDebugStatus();
      }),
      this.eventBus.on('repair:debugHit', ({ target }) => {
        this.lastDebugHit = target;
        this.syncDebugStatus();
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

  private syncDebugStoryLabel(unlocked: boolean): void {
    if (!this.debugStoryButton) {
      return;
    }
    this.debugStoryButton.textContent = unlocked ? 'الجانب: مفتوح' : 'الجانب: مغلق';
  }

  private syncRepairCard(job: RepairJobState | null): void {
    if (!job) {
      this.jobCustomerValue.textContent = '—';
      this.jobSourceValue.textContent = '—';
      this.jobRewardValue.textContent = '—';
      this.jobSymptomValue.textContent = '';
      this.jobStepHint.textContent = '';
      return;
    }

    this.jobCustomerValue.textContent = job.customerName;
    this.jobSourceValue.textContent = job.sourceLabel;
    this.jobRewardValue.textContent = `${String(job.rewardEur)} €`;
    this.jobSymptomValue.textContent = `${job.deviceLabel} — ${job.symptomHint}`;

    switch (job.phase) {
      case 'cover_closed':
        this.jobStepHint.textContent = 'المس الغطاء الجانبي لفتحه';
        break;
      case 'cover_open':
        this.jobStepHint.textContent =
          'المس قطعة لفحص مواصفتها • اسحب أو اضغط مطوّلاً لفك العاطلة';
        break;
      case 'part_removed':
        this.jobStepHint.textContent =
          job.selectedSpareIndex === null
            ? 'اختر البديل الصحيح من الصندوق على اليمين'
            : 'المس المكان المضيء داخل الكيس للتركيب';
        break;
      case 'part_installed':
        this.jobStepHint.textContent = 'أغلق الغطاء الجانبي بلمسة';
        break;
      case 'cover_closed_after':
        this.jobStepHint.textContent = 'اضغط زر التشغيل أعلى الكيس للاختبار';
        break;
      case 'boot_success':
      case 'paid':
        this.jobStepHint.textContent = 'تم الإقلاع واستلام الأجر!';
        break;
    }
  }

  private syncInteractionUi(): void {
    const state = this.stateStore.getState();
    const isActiveDay = state.dayPhase === 'active';
    const isSleeping = state.dayPhase === 'sleeping';

    this.sleepFadeOverlay.classList.toggle('sleep-fade-overlay-active', isSleeping);

    const inFocus = this.currentFocus !== null;
    const inWorkbench = isActiveDay && this.currentFocus === 'workbench';

    this.reticle.hidden = !isActiveDay || inFocus;
    this.reticle.classList.toggle(
      'hud-reticle-active',
      isActiveDay && !inFocus && this.currentTarget !== null,
    );

    const job = state.activeRepair;
    const hasJob = job !== null;
    const hasUnfinishedJob =
      job !== null && job.phase !== 'boot_success' && job.phase !== 'paid';
    this.backButton.hidden = !isActiveDay || !inFocus;
    this.resetButton.hidden = !inWorkbench || !hasUnfinishedJob;
    if (this.debugHitboxesButton) {
      this.debugHitboxesButton.hidden = !inWorkbench || !hasJob;
    }
    if (this.debugStatusBadge) {
      this.debugStatusBadge.hidden = !inWorkbench || !hasJob;
      this.syncDebugStatus();
    }
    if (this.debugStoryButton) {
      this.debugStoryButton.hidden = !isActiveDay || (inFocus && !inWorkbench);
    }
    if (this.debugNextJobButton) {
      this.debugNextJobButton.hidden = !isActiveDay || (inFocus && !inWorkbench);
    }
    if (this.debugClearSaveButton) {
      this.debugClearSaveButton.hidden = !isActiveDay || (inFocus && !inWorkbench);
    }
    this.jobChip.hidden = !inWorkbench || !hasJob;
    this.laptopOverlay.hidden = !isActiveDay || this.currentFocus !== 'laptop';

    if (!inWorkbench) {
      this.partHintChip.hidden = true;
    }

    if (!isActiveDay || inFocus || !this.currentTarget) {
      this.interactButton.hidden = true;
      return;
    }

    this.interactButton.hidden = false;
    this.interactButton.textContent = this.currentTarget.label;
  }

  private triggerPayoutCelebration(): void {
    if (this.moneyPulseTimerId !== null) {
      window.clearTimeout(this.moneyPulseTimerId);
    }
    this.moneyPill.classList.remove('hud-money-pulse');
    window.requestAnimationFrame(() => {
      this.moneyPill.classList.add('hud-money-pulse');
    });
    this.moneyPulseTimerId = window.setTimeout(() => {
      this.moneyPill.classList.remove('hud-money-pulse');
      this.moneyPulseTimerId = null;
    }, 900);

    if (this.fxCleanupTimerId !== null) {
      window.clearTimeout(this.fxCleanupTimerId);
    }
    this.payoutFxLayer.replaceChildren();

    const targetRect = this.moneyPill.getBoundingClientRect();
    const targetX = targetRect.left + targetRect.width / 2;
    const targetY = targetRect.top + targetRect.height / 2;

    for (let i = 0; i < 5; i += 1) {
      const coin = document.createElement('span');
      coin.className = 'flying-euro';
      coin.textContent = '€';
      const startX = window.innerWidth * 0.5 + (i - 2) * 28;
      const startY = window.innerHeight * 0.54 + (i % 2) * 14;
      coin.style.setProperty('--sx', `${String(startX)}px`);
      coin.style.setProperty('--sy', `${String(startY)}px`);
      coin.style.setProperty('--dx', `${String(targetX - startX)}px`);
      coin.style.setProperty('--dy', `${String(targetY - startY)}px`);
      coin.style.animationDelay = `${String(i * 65)}ms`;
      this.payoutFxLayer.appendChild(coin);
    }

    this.fxCleanupTimerId = window.setTimeout(() => {
      this.payoutFxLayer.replaceChildren();
      this.fxCleanupTimerId = null;
    }, 1150);
  }

  private clearPartHint(): void {
    if (this.partHintTimerId !== null) {
      window.clearTimeout(this.partHintTimerId);
      this.partHintTimerId = null;
    }
    this.partHintChip.hidden = true;
  }

  private syncDebugStatus(): void {
    if (!this.debugStatusBadge) {
      return;
    }
    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      this.debugStatusBadge.textContent = 'phase: none | spare: none | hit: none';
      return;
    }
    const selectedSpare =
      job.selectedSpareIndex !== null
        ? (job.spareOptions[job.selectedSpareIndex]?.spareId ?? 'none')
        : 'none';
    this.debugStatusBadge.textContent = `phase: ${job.phase} | spare: ${selectedSpare} | hit: ${this.lastDebugHit}`;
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
    }, 3200);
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
    }, 2500);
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

  private readonly handleJobChipToggle = (): void => {
    this.jobChipExpanded = !this.jobChipExpanded;
    this.jobChipDetails.hidden = !this.jobChipExpanded;
    this.jobChip.setAttribute('aria-expanded', String(this.jobChipExpanded));
  };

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

  private readonly handleResetClick = (): void => {
    this.eventBus.emit('repair:reset');
  };

  private readonly handleDebugHitboxesClick = (): void => {
    this.hitboxesShown = !this.hitboxesShown;
    if (this.debugHitboxesButton) {
      this.debugHitboxesButton.textContent = this.hitboxesShown
        ? STEP_15_STRINGS.debugHideHitboxesButton
        : STEP_15_STRINGS.debugShowHitboxesButton;
    }
    this.eventBus.emit('repair:toggleHitboxes');
  };

  private readonly handleDebugStoryClick = (): void => {
    this.eventBus.emit('story:toggleNebenjob');
  };

  private readonly handleDebugNextJobClick = (): void => {
    this.eventBus.emit('repair:spawnNext');
  };

  private readonly handleDebugClearSaveClick = (): void => {
    this.eventBus.emit('save:reset');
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
    if (this.moneyPulseTimerId !== null) {
      window.clearTimeout(this.moneyPulseTimerId);
      this.moneyPulseTimerId = null;
    }
    if (this.fxCleanupTimerId !== null) {
      window.clearTimeout(this.fxCleanupTimerId);
      this.fxCleanupTimerId = null;
    }

    this.jobChip.removeEventListener('click', this.handleJobChipToggle);
    this.settingsButton.removeEventListener('click', this.handleSettingsToggle);
    this.perfToggleButton.removeEventListener('click', this.handlePerfToggle);
    this.fullscreenButton.removeEventListener('click', this.handleFullscreenClick);
    this.sensitivityInput.removeEventListener('input', this.handleSensitivityInput);
    this.interactButton.removeEventListener('click', this.handleInteractClick);
    this.backButton.removeEventListener('click', this.handleBackClick);
    this.resetButton.removeEventListener('click', this.handleResetClick);
    this.debugHitboxesButton?.removeEventListener('click', this.handleDebugHitboxesClick);
    this.debugStoryButton?.removeEventListener('click', this.handleDebugStoryClick);
    this.debugNextJobButton?.removeEventListener('click', this.handleDebugNextJobClick);
    this.debugClearSaveButton?.removeEventListener(
      'click',
      this.handleDebugClearSaveClick,
    );
    document.removeEventListener('fullscreenchange', this.onFullscreenChangeBound);
    this.tagesberichtModal.dispose();
    this.sleepFadeOverlay.remove();
    this.perfOverlay.dispose();
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.root.remove();
  }
}
