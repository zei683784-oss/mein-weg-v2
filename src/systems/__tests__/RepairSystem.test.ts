import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/EventBus';
import { StateStore, type RepairJobState } from '../../core/StateStore';
import { getRepairPhaseEligibility, RepairSystem } from '../RepairSystem';

function createHarness(): {
  readonly eventBus: EventBus;
  readonly stateStore: StateStore;
  readonly repairSystem: RepairSystem;
  readonly failedEvents: { reason: string; part: string }[];
  readonly toasts: string[];
  readonly hints: string[];
  readonly completedEvents: { jobId: string; rewardEur: number }[];
  cleanup: () => void;
} {
  const eventBus = new EventBus();
  const stateStore = new StateStore();
  const repairSystem = new RepairSystem(eventBus, stateStore);
  const failedEvents: { reason: string; part: string }[] = [];
  const toasts: string[] = [];
  const hints: string[] = [];
  const completedEvents: { jobId: string; rewardEur: number }[] = [];

  eventBus.on('repair:failedAttempt', (payload) => {
    failedEvents.push(payload);
  });
  eventBus.on('hud:toast', ({ message }) => {
    toasts.push(message);
  });
  eventBus.on('repair:hint', ({ label }) => {
    hints.push(label);
  });
  eventBus.on('repair:completed', (payload) => {
    completedEvents.push(payload);
  });

  return {
    eventBus,
    stateStore,
    repairSystem,
    failedEvents,
    toasts,
    hints,
    completedEvents,
    cleanup: () => {
      repairSystem.dispose();
      eventBus.clear();
      stateStore.clearListeners();
    },
  };
}

function getJobOrThrow(stateStore: StateStore): RepairJobState {
  const job = stateStore.getState().activeRepair;
  if (!job) {
    throw new Error('Expected activeRepair to exist');
  }
  return job;
}

function findCorrectSpareIndex(job: RepairJobState): number {
  const idx = job.spareOptions.findIndex(
    (option) => option.part === job.faultyPart && option.spec === job.requiredSpec,
  );
  if (idx < 0) {
    throw new Error('Expected a valid matching spare option');
  }
  return idx;
}

function expectInitialUnstartedState(job: RepairJobState): void {
  expect(job.phase).toBe('cover_closed');
  expect(job.inspectedPart).toBeNull();
  expect(job.selectedSpareIndex).toBeNull();
  expect(job.installedPart).toBeNull();
  expect(job.installedSpareId).toBeNull();
  expect(job.installedSpec).toBeNull();
}

describe('RepairSystem state machine & reset rules', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('derives touch target eligibility strictly from job.phase', () => {
    const { stateStore, cleanup } = createHarness();
    const baseJob = getJobOrThrow(stateStore);

    expect(getRepairPhaseEligibility(null)).toEqual({
      cover: false,
      internalParts: false,
      spares: false,
      installGuide: false,
      powerButton: false,
    });

    expect(getRepairPhaseEligibility({ ...baseJob, phase: 'cover_closed' })).toEqual({
      cover: true,
      internalParts: false,
      spares: false,
      installGuide: false,
      powerButton: false,
    });

    expect(
      getRepairPhaseEligibility({
        ...baseJob,
        phase: 'cover_open',
        selectedSpareIndex: 0,
      }),
    ).toEqual({
      cover: true,
      internalParts: true,
      spares: true,
      installGuide: false,
      powerButton: false,
    });

    expect(
      getRepairPhaseEligibility({
        ...baseJob,
        phase: 'part_removed',
        selectedSpareIndex: null,
      }).installGuide,
    ).toBe(false);

    expect(
      getRepairPhaseEligibility({
        ...baseJob,
        phase: 'part_removed',
        selectedSpareIndex: 0,
      }).installGuide,
    ).toBe(true);

    expect(
      getRepairPhaseEligibility({
        ...baseJob,
        phase: 'part_installed',
        selectedSpareIndex: null,
      }),
    ).toEqual({
      cover: true,
      internalParts: true,
      spares: true,
      installGuide: false,
      powerButton: false,
    });

    expect(
      getRepairPhaseEligibility({ ...baseJob, phase: 'cover_closed_after' }),
    ).toEqual({
      cover: true,
      internalParts: false,
      spares: false,
      installGuide: false,
      powerButton: true,
    });

    expect(getRepairPhaseEligibility({ ...baseJob, phase: 'paid' })).toEqual({
      cover: false,
      internalParts: false,
      spares: false,
      installGuide: false,
      powerButton: false,
    });

    cleanup();
  });

  it('resets activeRepair completely from every unfinished phase including selectedSpareIndex', () => {
    const phases: RepairJobState['phase'][] = [
      'cover_closed',
      'cover_open',
      'part_removed',
      'part_installed',
      'cover_closed_after',
    ];

    for (const phase of phases) {
      const { eventBus, stateStore, cleanup } = createHarness();
      const job = getJobOrThrow(stateStore);
      const startMoney = stateStore.getState().moneyEur;
      const startTime = stateStore.getState().timeMinutes;

      stateStore.updateActiveRepair((current) => ({
        ...current,
        phase,
        inspectedPart: current.faultyPart,
        selectedSpareIndex: 1,
        installedPart:
          phase === 'part_installed' || phase === 'cover_closed_after'
            ? current.faultyPart
            : null,
        installedSpareId:
          phase === 'part_installed' || phase === 'cover_closed_after'
            ? (current.spareOptions[0]?.spareId ?? null)
            : null,
        installedSpec:
          phase === 'part_installed' || phase === 'cover_closed_after'
            ? current.requiredSpec
            : null,
      }));

      eventBus.emit('repair:reset');

      const after = getJobOrThrow(stateStore);
      expect(after.jobId).toBe(job.jobId);
      expectInitialUnstartedState(after);
      expect(stateStore.getState().moneyEur).toBe(startMoney);
      expect(stateStore.getState().timeMinutes).toBe(startTime);

      cleanup();
    }
  });

  it('allows selecting a spare in cover_open, resets cleanly, and lets faulty part inspect/remove without install rejection', () => {
    const { eventBus, stateStore, failedEvents, toasts, cleanup } = createHarness();
    const initialJob = getJobOrThrow(stateStore);

    // Step 1: open cover & select spare in cover_open
    eventBus.emit('repair:toggleCover');
    expect(getJobOrThrow(stateStore).phase).toBe('cover_open');
    eventBus.emit('repair:selectSpare', { spareIndex: 0 });
    expect(getJobOrThrow(stateStore).selectedSpareIndex).toBe(0);

    // Step 2: reset job
    eventBus.emit('repair:reset');
    expectInitialUnstartedState(getJobOrThrow(stateStore));

    // Step 3: reopen cover, inspect faulty part, remove faulty part
    eventBus.emit('repair:toggleCover');
    expect(getJobOrThrow(stateStore).phase).toBe('cover_open');

    eventBus.emit('repair:inspectPart', { part: initialJob.faultyPart });
    expect(getJobOrThrow(stateStore).inspectedPart).toBe(initialJob.faultyPart);

    eventBus.emit('repair:removePart', { part: initialJob.faultyPart });
    expect(getJobOrThrow(stateStore).phase).toBe('part_removed');

    expect(failedEvents).toHaveLength(0);
    expect(toasts.some((msg) => msg.includes('لا يمكن تركيب قطعة قبل فك'))).toBe(false);

    cleanup();
  });

  it('rejects explicit installPart before removal without mutating state', () => {
    const { eventBus, stateStore, failedEvents, cleanup } = createHarness();
    const job = getJobOrThrow(stateStore);

    eventBus.emit('repair:installPart', { part: job.faultyPart });
    expect(getJobOrThrow(stateStore).phase).toBe('cover_closed');
    expect(failedEvents[0]?.reason).toBe('out_of_order');

    eventBus.emit('repair:toggleCover');
    eventBus.emit('repair:selectSpare', { spareIndex: findCorrectSpareIndex(job) });
    eventBus.emit('repair:installPart', { part: job.faultyPart });

    expect(getJobOrThrow(stateStore).phase).toBe('cover_open');
    expect(getJobOrThrow(stateStore).installedPart).toBeNull();
    expect(failedEvents[1]?.reason).toBe('out_of_order');

    cleanup();
  });

  it('resets after faulty part removal and completes full repair to payout', () => {
    vi.useFakeTimers();
    const { eventBus, stateStore, completedEvents, cleanup } = createHarness();
    const initialJob = getJobOrThrow(stateStore);
    const startMoney = stateStore.getState().moneyEur;
    const correctIndex = findCorrectSpareIndex(initialJob);
    const expectedSpareId = initialJob.spareOptions[correctIndex]?.spareId;

    // Remove faulty part, pick spare, then reset back to initial state
    eventBus.emit('repair:toggleCover');
    eventBus.emit('repair:removePart', { part: initialJob.faultyPart });
    eventBus.emit('repair:selectSpare', { spareIndex: correctIndex });
    eventBus.emit('repair:reset');
    expectInitialUnstartedState(getJobOrThrow(stateStore));

    // Complete full sequence cleanly
    eventBus.emit('repair:toggleCover');
    eventBus.emit('repair:removePart', { part: initialJob.faultyPart });
    eventBus.emit('repair:selectSpare', { spareIndex: correctIndex });
    eventBus.emit('repair:installPart', { part: initialJob.faultyPart });

    const installedJob = getJobOrThrow(stateStore);
    expect(installedJob.phase).toBe('part_installed');
    expect(installedJob.installedSpareId).toBe(expectedSpareId);

    eventBus.emit('repair:toggleCover');
    expect(getJobOrThrow(stateStore).phase).toBe('cover_closed_after');

    eventBus.emit('repair:powerOn');
    expect(completedEvents).toHaveLength(1);
    expect(getJobOrThrow(stateStore).phase).toBe('paid');
    expect(stateStore.getState().moneyEur).toBe(startMoney + initialJob.rewardEur);

    cleanup();
  });

  it('pays out only once per jobId and ignores repair:reset on paid or boot_success jobs', () => {
    vi.useFakeTimers();
    const { eventBus, stateStore, cleanup } = createHarness();
    const job = getJobOrThrow(stateStore);
    const startMoney = stateStore.getState().moneyEur;
    const correctIndex = findCorrectSpareIndex(job);

    eventBus.emit('repair:toggleCover');
    eventBus.emit('repair:removePart', { part: job.faultyPart });
    eventBus.emit('repair:selectSpare', { spareIndex: correctIndex });
    eventBus.emit('repair:installPart', { part: job.faultyPart });
    eventBus.emit('repair:toggleCover');
    eventBus.emit('repair:powerOn');

    // Attempt duplicate payout
    eventBus.emit('repair:completed', { jobId: job.jobId, rewardEur: job.rewardEur });
    eventBus.emit('repair:completed', { jobId: job.jobId, rewardEur: job.rewardEur });
    expect(stateStore.getState().moneyEur).toBe(startMoney + job.rewardEur);
    expect(stateStore.getState().repairsCompleted).toBe(1);

    // Attempt reset on paid job
    eventBus.emit('repair:reset');
    expect(getJobOrThrow(stateStore).phase).toBe('paid');

    // Attempt reset on boot_success job
    stateStore.updateActiveRepair((current) => ({ ...current, phase: 'boot_success' }));
    eventBus.emit('repair:reset');
    expect(getJobOrThrow(stateStore).phase).toBe('boot_success');

    cleanup();
  });

  it('never repeats the same faultyPart on consecutive repair:spawnNext calls', () => {
    const { eventBus, stateStore, cleanup } = createHarness();
    let prevPart = getJobOrThrow(stateStore).faultyPart;

    for (let i = 0; i < 12; i += 1) {
      eventBus.emit('repair:spawnNext');
      const nextPart = getJobOrThrow(stateStore).faultyPart;
      expect(nextPart).not.toBe(prevPart);
      prevPart = nextPart;
    }

    cleanup();
  });
});
