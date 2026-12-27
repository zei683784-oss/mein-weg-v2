import type { EventBus } from '../core/EventBus';
import type { StateStore } from '../core/StateStore';
import {
  INITIAL_REPAIR_JOB,
  REPAIR_PARTS,
  type RepairPartId,
} from '../data/repairCatalog';
import { createRepairJobState } from '../core/StateStore';

/**
 * Owns PC repair Nebenjob state rules for Step 1.4a (NO 3D objects, NO direct DOM/pointer events).
 * Step 1.4a covers: side cover toggle, part inspection hints, removing the faulty part to ESD mat,
 * and debug reset via EventBus. Installation, boot test, and payouts arrive in Step 1.4b.
 */
export class RepairSystem {
  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly unsubs: (() => void)[] = [];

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
      this.eventBus.on('repair:reset', () => {
        this.handleReset();
      }),
    );
  }

  private handleToggleCover(): void {
    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    const nextOpen = !job.coverOpen;
    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      coverOpen: nextOpen,
      inspectedPart: nextOpen ? current.inspectedPart : null,
    }));
  }

  private handleInspectPart(part: RepairPartId): void {
    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    if (!job.coverOpen) {
      this.eventBus.emit('repair:failedAttempt', { reason: 'cover_closed', part });
      this.eventBus.emit('hud:toast', { message: 'افتح الغطاء الجانبي أولاً' });
      return;
    }

    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      inspectedPart: part,
    }));

    const meta = REPAIR_PARTS[part];
    this.eventBus.emit('repair:hint', {
      label: meta.fullLabel,
      part,
    });
  }

  private handleRemovePart(part: RepairPartId): void {
    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    if (!job.coverOpen) {
      this.eventBus.emit('repair:failedAttempt', { reason: 'cover_closed', part });
      this.eventBus.emit('hud:toast', { message: 'افتح الغطاء الجانبي أولاً' });
      return;
    }

    if (job.removedPart === part) {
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
      inspectedPart: part,
      removedPart: part,
    }));

    this.eventBus.emit('repair:partRemoved', { part });
    this.eventBus.emit('repair:hint', {
      label: `${REPAIR_PARTS[part].fullLabel} — تم فكها على بساط ESD`,
      part,
    });
  }

  private handleReset(): void {
    const job = this.stateStore.getState().activeRepair;
    if (!job) {
      return;
    }

    this.stateStore.updateActiveRepair((current) => ({
      ...current,
      coverOpen: false,
      inspectedPart: null,
      removedPart: null,
      installedPart: null,
      powerTested: false,
      status: 'pending',
    }));

    this.eventBus.emit('hud:toast', { message: 'تمت إعادة المهمة لحالتها الأولى' });
  }

  public dispose(): void {
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
  }
}
