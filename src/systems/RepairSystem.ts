import type { EventBus } from '../core/EventBus';
import { createRepairJobState, type StateStore } from '../core/StateStore';
import {
  generateNextRepairJob,
  INITIAL_REPAIR_JOB,
  REPAIR_PARTS,
  type RepairPartId,
} from '../data/repairCatalog';

const NEXT_JOB_DELAY_MS = 2400;

/**
 * Single authority for PC Nebenjob repair rules & state transitions:
 * cover_closed -> cover_open -> part_removed -> part_installed -> cover_closed_after -> boot_success -> paid
 *
 * Strictly gated by `story.nebenjobUnlocked` in StateStore.
 * Payout is idempotent by jobId and occurs ONLY via `repair:completed` after `boot_success`.
 */
export class RepairSystem {
  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly unsubs: (() => void)[] = [];
  private nextJobTimerId: number | null = null;

  public constructor(eventBus: EventBus, stateStore: StateStore) {
    this.eventBus = eventBus;
    this.stateStore = stateStore;

    if (!this.stateStore.getState().activeRepair) {
      this.stateStore.setActiveRepair(createRepairJobState(INITIAL_REPAIR_JOB));
    }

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
      this.eventBus.on('repair:reset', () => {
        this.handleDebugReset();
      }),
      this.eventBus.on('story:toggleNebenjob', () => {
        this.handleToggleNebenjob();
      }),
    );
  }

  private isUnlocked(): boolean {
    return this.stateStore.getState().story.nebenjobUnlocked;
  }

  private handleToggleNebenjob(): void {
    const nextUnlocked = !this.isUnlocked();
    if (!nextUnlocked && this.nextJobTimerId !== null) {
      window.clearTimeout(this.nextJobTimerId);
      this.nextJobTimerId = null;
    }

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

    if (job.phase !== 'cover_open' && job.phase !== 'part_removed') {
      return;
    }

    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      inspectedPart: part,
    }));

    const meta = REPAIR_PARTS[part];
    // Show spec on faulty part so player matches replacement by observation (not guessing).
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
      selectedSpareIndex: null,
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

    // Allow inspecting spare label anytime, but lifting/selecting requires part_removed phase.
    this.eventBus.emit('repair:hint', {
      label: `بديلة: ${spare.label}`,
      part: spare.part,
    });

    if (job.phase !== 'part_removed') {
      this.eventBus.emit('hud:toast', {
        message:
          job.phase === 'cover_closed' || job.phase === 'cover_open'
            ? 'افتح الكيس وفك القطعة العاطلة أولاً'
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
      installedSpec: spare.spec,
      selectedSpareIndex: null,
    }));

    this.eventBus.emit('repair:partInstalled', { part: spare.part });
    this.eventBus.emit('hud:toast', {
      message: 'تم تركيب القطعة الصحيحة! أغلق الغطاء الجانبي',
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
      job.installedSpec !== job.requiredSpec
    ) {
      this.eventBus.emit('repair:failedAttempt', {
        reason: 'out_of_order',
        part: job.faultyPart,
      });
      this.eventBus.emit('hud:toast', {
        message: 'لا يمكن الإقلاع قبل تركيب القطعة الصحيحة وإغلاق الغطاء',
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
      message: 'نجح الإقلاع! تم استلام الأجر — جاري تجهيز الزبون التالي',
    });

    if (this.nextJobTimerId !== null) {
      window.clearTimeout(this.nextJobTimerId);
    }

    this.nextJobTimerId = window.setTimeout(() => {
      this.nextJobTimerId = null;
      this.spawnNextJob();
    }, NEXT_JOB_DELAY_MS);
  }

  private spawnNextJob(): void {
    const state = this.stateStore.getState();
    if (!state.story.nebenjobUnlocked) {
      return;
    }

    const prevPart = state.activeRepair ? state.activeRepair.faultyPart : 'ram';
    const prevCustomer = state.activeRepair?.customerName;
    const nextSerial = state.nextRepairSerial;
    const template = generateNextRepairJob(nextSerial, prevPart, prevCustomer);

    this.stateStore.setActiveRepair(createRepairJobState(template), nextSerial + 1);
    this.eventBus.emit('hud:toast', {
      message: `زبون جديد: ${template.customerName} (${template.sourceLabel})`,
    });
  }

  private handleDebugReset(): void {
    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    // Debug reset works ONLY on unfinished jobs and never refunds/re-pays completed jobs.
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
      installedSpec: null,
    }));

    this.eventBus.emit('hud:toast', { message: 'تمت إعادة المهمة لحالتها الأولى' });
  }

  public dispose(): void {
    if (this.nextJobTimerId !== null) {
      window.clearTimeout(this.nextJobTimerId);
      this.nextJobTimerId = null;
    }
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
  }
}
