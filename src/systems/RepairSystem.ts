import type { EventBus } from '../core/EventBus';
import {
  createRepairJobState,
  type RepairJobState,
  type StateStore,
} from '../core/StateStore';
import {
  generateNextRepairJob,
  REPAIR_PARTS,
  type RepairPartId,
} from '../data/repairCatalog';

const CLEAR_PAID_TABLE_DELAY_MS = 1800;

export interface RepairPhaseEligibility {
  readonly cover: boolean;
  readonly internalParts: boolean;
  readonly spares: boolean;
  readonly installGuide: boolean;
  readonly powerButton: boolean;
}

/**
 * Single Source of Truth deriving which 3D touch targets are raycast-eligible
 * strictly from the current job state.
 */
export function getRepairPhaseEligibility(
  job: RepairJobState | null,
): RepairPhaseEligibility {
  if (!job) {
    return {
      cover: false,
      internalParts: false,
      spares: false,
      installGuide: false,
      powerButton: false,
    };
  }

  switch (job.phase) {
    case 'cover_closed':
      return {
        cover: true,
        internalParts: false,
        spares: false,
        installGuide: false,
        powerButton: false,
      };
    case 'cover_open':
      return {
        cover: true,
        internalParts: true,
        spares: true,
        installGuide: false,
        powerButton: false,
      };
    case 'part_removed':
      return {
        cover: true,
        internalParts: true,
        spares: true,
        installGuide: job.selectedSpareIndex !== null,
        powerButton: false,
      };
    case 'part_installed':
      return {
        cover: true,
        internalParts: true,
        spares: true,
        installGuide: false,
        powerButton: false,
      };
    case 'cover_closed_after':
      return {
        cover: true,
        internalParts: false,
        spares: false,
        installGuide: false,
        powerButton: true,
      };
    case 'boot_success':
    case 'paid':
      return {
        cover: false,
        internalParts: false,
        spares: false,
        installGuide: false,
        powerButton: false,
      };
  }
}

/**
 * Single authority for PC Nebenjob repair rules & state transitions:
 * cover_closed -> cover_open -> part_removed -> part_installed -> cover_closed_after -> boot_success -> paid
 *
 * Customer arrivals are tied strictly to the day cycle (Step 1.5) or `?debug=1` (`repair:spawnNext`).
 * After payout, the workbench empties with no automatic next-job timer.
 * Payout is idempotent by jobId and occurs ONLY via `repair:completed` after `boot_success`.
 */
export class RepairSystem {
  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly unsubs: (() => void)[] = [];
  private clearPaidTimerId: ReturnType<typeof globalThis.setTimeout> | null = null;

  public constructor(eventBus: EventBus, stateStore: StateStore) {
    this.eventBus = eventBus;
    this.stateStore = stateStore;

    this.unsubs.push(
      this.eventBus.on('repair:toggleCover', () => {
        this.handleToggleCover();
      }),
      this.eventBus.on('repair:inspectPart', ({ part }) => {
        this.handleInspectPart(part);
      }),
      this.eventBus.on('repair:removePart', ({ part }) => {
        this.handleRemovePart(part);
      }),
      this.eventBus.on('repair:selectSpare', ({ spareIndex }) => {
        this.handleSelectSpare(spareIndex);
      }),
      this.eventBus.on('repair:installPart', ({ part }) => {
        this.handleInstallPart(part);
      }),
      this.eventBus.on('repair:powerOn', () => {
        this.handlePowerOn();
      }),
      this.eventBus.on('repair:completed', ({ jobId }) => {
        this.handleCompletedPayout(jobId);
      }),
      this.eventBus.on('repair:spawnNext', () => {
        this.spawnNextJob();
      }),
      this.eventBus.on('repair:reset', () => {
        this.handleReset();
      }),
      this.eventBus.on('story:toggleNebenjob', () => {
        this.handleToggleNebenjob();
      }),
      this.eventBus.on('focus:exit', () => {
        const job = this.stateStore.getState().activeRepair;
        if (job?.phase === 'paid') {
          this.clearCompletedWorkbench(false);
        }
      }),
    );
  }

  private isUnlocked(): boolean {
    return this.stateStore.getState().story.nebenjobUnlocked;
  }

  private cancelClearTimer(): void {
    if (this.clearPaidTimerId !== null) {
      globalThis.clearTimeout(this.clearPaidTimerId);
      this.clearPaidTimerId = null;
    }
  }

  private clearCompletedWorkbench(showMessage: boolean): void {
    this.cancelClearTimer();
    const job = this.stateStore.getState().activeRepair;
    if (job?.phase !== 'paid') {
      return;
    }

    this.stateStore.setActiveRepair(null);
    this.eventBus.emit('focus:exit');
    if (showMessage) {
      this.eventBus.emit('hud:toast', {
        message: 'لا زبائن الآن، الزبون التالي يوصل لاحقاً',
      });
    }
  }

  private handleToggleNebenjob(): void {
    const nextUnlocked = !this.isUnlocked();
    this.cancelClearTimer();

    this.stateStore.setNebenjobUnlocked(nextUnlocked);
    if (!nextUnlocked) {
      this.eventBus.emit('focus:exit');
      this.eventBus.emit('hud:toast', { message: 'تم إغلاق الشغل الجانبي للاختبار' });
    } else {
      this.eventBus.emit('hud:toast', { message: 'تم فتح الشغل الجانبي للاختبار' });
    }
  }

  private handleToggleCover(): void {
    if (!this.isUnlocked()) {
      this.eventBus.emit('hud:toast', { message: 'لا توجد زبائن بعد' });
      return;
    }

    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      this.eventBus.emit('hud:toast', {
        message: 'لا زبائن الآن، الزبون التالي يوصل لاحقاً',
      });
      return;
    }

    if (job.phase === 'cover_closed') {
      this.stateStore.updateActiveRepair((current) => ({
        ...current,
        phase: 'cover_open',
      }));
      return;
    }

    if (job.phase === 'cover_open') {
      this.stateStore.updateActiveRepair((current) => ({
        ...current,
        phase: 'cover_closed',
        inspectedPart: null,
      }));
      return;
    }

    if (job.phase === 'part_installed') {
      this.stateStore.updateActiveRepair((current) => ({
        ...current,
        phase: 'cover_closed_after',
        selectedSpareIndex: null,
      }));
      this.eventBus.emit('hud:toast', {
        message: 'تم إغلاق الغطاء — اضغط زر التشغيل لاختبار الإقلاع',
      });
      return;
    }

    if (job.phase === 'cover_closed_after') {
      this.eventBus.emit('hud:toast', {
        message: 'اضغط زر التشغيل أعلى الكيس لاختبار الإقلاع',
      });
      return;
    }

    if (job.phase === 'part_removed') {
      this.eventBus.emit('hud:toast', {
        message: 'ركّب القطعة البديلة المناسبة قبل إغلاق الغطاء',
      });
    }
  }

  private handleInspectPart(part: RepairPartId): void {
    if (!this.isUnlocked()) {
      return;
    }

    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    if (job.phase === 'cover_closed') {
      this.eventBus.emit('repair:failedAttempt', { reason: 'cover_closed', part });
      this.eventBus.emit('hud:toast', { message: 'افتح الغطاء الجانبي أولاً' });
      return;
    }

    // Removed faulty part on ESD mat stays non-selectable/non-reinstallable.
    if (
      part === job.faultyPart &&
      (job.phase === 'part_removed' ||
        job.phase === 'part_installed' ||
        job.phase === 'cover_closed_after' ||
        job.phase === 'boot_success' ||
        job.phase === 'paid')
    ) {
      this.eventBus.emit('repair:hint', {
        label: 'قطعة عاطلة مفكوكة — لا يمكن إعادة تركيبها',
        part,
      });
      return;
    }

    if (job.phase !== 'cover_open' && job.phase !== 'part_removed') {
      return;
    }

    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      inspectedPart: part,
    }));

    const meta = REPAIR_PARTS[part];
    const specSuffix = part === job.faultyPart ? ` · ${job.requiredSpec}` : '';
    this.eventBus.emit('repair:hint', {
      label: `${meta.labelAr} (${meta.code}${specSuffix})`,
      part,
    });
  }

  private handleRemovePart(part: RepairPartId): void {
    if (!this.isUnlocked()) {
      return;
    }

    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    if (job.phase === 'cover_closed') {
      this.eventBus.emit('repair:failedAttempt', { reason: 'cover_closed', part });
      this.eventBus.emit('hud:toast', { message: 'افتح الغطاء الجانبي أولاً' });
      return;
    }

    if (job.phase !== 'cover_open') {
      this.eventBus.emit('repair:failedAttempt', { reason: 'out_of_order', part });
      return;
    }

    if (part !== job.faultyPart) {
      this.eventBus.emit('repair:failedAttempt', { reason: 'healthy_part', part });
      this.eventBus.emit('hud:toast', {
        message: 'هذه القطعة سليمة — افحص مؤشر العطل داخل الكيس',
      });
      return;
    }

    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      phase: 'part_removed',
      inspectedPart: part,
    }));

    const meta = REPAIR_PARTS[part];
    this.eventBus.emit('repair:partRemoved', { part });
    this.eventBus.emit('repair:hint', {
      label: `مطلوب: ${meta.labelAr} (${meta.code} · ${job.requiredSpec})`,
      part,
    });
  }

  private handleSelectSpare(spareIndex: number): void {
    if (!this.isUnlocked()) {
      return;
    }

    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    const spare = job.spareOptions[spareIndex];
    if (!spare) {
      return;
    }

    if (job.installedSpareId === spare.spareId) {
      return;
    }

    this.eventBus.emit('repair:hint', {
      label: `بديلة: ${spare.label}`,
      part: spare.part,
    });

    if (job.phase !== 'cover_open' && job.phase !== 'part_removed') {
      this.eventBus.emit('hud:toast', {
        message:
          job.phase === 'cover_closed'
            ? 'افتح الغطاء الجانبي أولاً'
            : 'تم تركيب القطعة بالفعل',
      });
      return;
    }

    const nextIndex = job.selectedSpareIndex === spareIndex ? null : spareIndex;
    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      selectedSpareIndex: nextIndex,
    }));
  }

  private handleInstallPart(targetPart: RepairPartId): void {
    if (!this.isUnlocked()) {
      return;
    }

    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    if (job.phase !== 'part_removed') {
      this.eventBus.emit('repair:failedAttempt', {
        reason: 'out_of_order',
        part: targetPart,
      });
      this.eventBus.emit('hud:toast', {
        message: 'لا يمكن تركيب قطعة قبل فك القطعة العاطلة',
      });
      return;
    }

    if (job.selectedSpareIndex === null) {
      this.eventBus.emit('repair:failedAttempt', {
        reason: 'no_spare_selected',
        part: targetPart,
      });
      this.eventBus.emit('hud:toast', {
        message: 'اختر قطعة بديلة من الصندوق على اليمين أولاً',
      });
      return;
    }

    const spare = job.spareOptions[job.selectedSpareIndex];
    if (!spare) {
      return;
    }

    if (targetPart !== job.faultyPart || spare.part !== job.faultyPart) {
      this.eventBus.emit('repair:failedAttempt', {
        reason: 'wrong_part',
        part: spare.part,
      });
      this.eventBus.emit('hud:toast', {
        message: `نوع القطعة غير مطابق! المطلوب: ${REPAIR_PARTS[job.faultyPart].code}`,
      });
      return;
    }

    if (spare.spec !== job.requiredSpec) {
      this.eventBus.emit('repair:failedAttempt', {
        reason: 'wrong_spec',
        part: spare.part,
      });
      this.eventBus.emit('hud:toast', {
        message: `مواصفة خاطئة (${spare.spec}) — المطلوب: ${job.requiredSpec}`,
      });
      return;
    }

    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      phase: 'part_installed',
      installedPart: spare.part,
      installedSpareId: spare.spareId,
      installedSpec: spare.spec,
      selectedSpareIndex: null,
    }));

    this.eventBus.emit('repair:partInstalled', { part: spare.part });
    this.eventBus.emit('hud:toast', {
      message: 'تم تركيب القطعة البديلة الصحيحة! أغلق الغطاء الجانبي',
    });
  }

  private handlePowerOn(): void {
    if (!this.isUnlocked()) {
      return;
    }

    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    if (
      job.phase !== 'cover_closed_after' ||
      job.installedPart !== job.faultyPart ||
      job.installedSpareId === null ||
      job.installedSpec !== job.requiredSpec
    ) {
      this.eventBus.emit('repair:failedAttempt', {
        reason: 'out_of_order',
        part: job.faultyPart,
      });
      this.eventBus.emit('hud:toast', {
        message: 'لا يمكن الإقلاع قبل تركيب القطعة البديلة الصحيحة وإغلاق الغطاء',
      });
      return;
    }

    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      phase: 'boot_success',
    }));

    this.eventBus.emit('repair:completed', {
      jobId: job.jobId,
      rewardEur: job.rewardEur,
    });
  }

  private handleCompletedPayout(jobId: string): void {
    const settled = this.stateStore.settleRepairPayout(jobId);
    if (!settled) {
      return;
    }

    this.eventBus.emit('hud:toast', {
      message: 'نجح الإقلاع وتم استلام الأجر!',
    });

    // Clear table after brief boot confirmation — do NOT auto-spawn next customer.
    this.cancelClearTimer();
    this.clearPaidTimerId = globalThis.setTimeout(() => {
      this.clearPaidTimerId = null;
      this.clearCompletedWorkbench(true);
    }, CLEAR_PAID_TABLE_DELAY_MS);
  }

  private spawnNextJob(): void {
    const state = this.stateStore.getState();
    if (!state.story.nebenjobUnlocked) {
      this.eventBus.emit('hud:toast', { message: 'لا توجد زبائن بعد' });
      return;
    }

    this.cancelClearTimer();
    const nextSerial = state.nextRepairSerial;
    const template = generateNextRepairJob(
      nextSerial,
      state.lastFaultyPart,
      state.lastCustomerName,
    );

    this.stateStore.setActiveRepair(createRepairJobState(template), nextSerial + 1);
    this.eventBus.emit('hud:toast', {
      message: `زبون جديد: ${template.customerName} (${template.sourceLabel})`,
    });
  }

  private handleReset(): void {
    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      this.eventBus.emit('hud:toast', { message: 'لا توجد مهمة حالية لإعادتها' });
      return;
    }

    if (job.phase === 'boot_success' || job.phase === 'paid') {
      this.eventBus.emit('hud:toast', {
        message: 'المهمة منتهية ومدفوعة — لا يمكن إعادتها',
      });
      return;
    }

    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      phase: 'cover_closed',
      inspectedPart: null,
      selectedSpareIndex: null,
      installedPart: null,
      installedSpareId: null,
      installedSpec: null,
    }));

    this.eventBus.emit('hud:toast', { message: 'تمت إعادة المهمة لحالتها الأولى' });
  }

  public dispose(): void {
    this.cancelClearTimer();
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
  }
}
