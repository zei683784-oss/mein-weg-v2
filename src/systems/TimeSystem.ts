import type { EventBus } from '../core/EventBus';
import {
  createRepairJobState,
  type RepairJobState,
  type RepairPhase,
  type StateStore,
} from '../core/StateStore';
import { DAY_CYCLE_CONFIG, REPAIR_TIME_COSTS_MINUTES } from '../data/constants';
import { generateNextRepairJob } from '../data/repairCatalog';
import { STEP_15_STRINGS } from '../data/strings';

/**
 * Single authority for activity-based game time and the day-cycle state machine:
 * active -> sleeping -> report -> newDay -> active
 *
 * No real-time countdown pressures the player. Repair steps advance in-game minutes
 * cleanly from REPAIR_TIME_COSTS_MINUTES (~2h 10m per full PC Nebenjob).
 */
export class TimeSystem {
  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly unsubs: (() => void)[] = [];

  private sleepTimerId: number | null = null;
  private reportTimerId: number | null = null;
  private lastTrackedJobId: string | null = null;
  private lastTrackedPhase: RepairPhase | null = null;

  public constructor(eventBus: EventBus, stateStore: StateStore) {
    this.eventBus = eventBus;
    this.stateStore = stateStore;

    const initialJob = this.stateStore.getState().activeRepair;
    this.lastTrackedJobId = initialJob ? initialJob.jobId : null;
    this.lastTrackedPhase = initialJob ? initialJob.phase : null;

    this.unsubs.push(
      this.stateStore.subscribe((next) => {
        this.handleRepairProgressForTime(next.activeRepair);
      }),
      this.eventBus.on('bed:interact', () => {
        this.eventBus.emit('day:sleepRequested');
      }),
      this.eventBus.on('day:sleepRequested', () => {
        this.handleSleepRequested();
      }),
      this.eventBus.on('report:close', () => {
        this.handleReportClose();
      }),
    );
  }

  private handleRepairProgressForTime(job: RepairJobState | null): void {
    if (!job) {
      this.lastTrackedJobId = null;
      this.lastTrackedPhase = null;
      return;
    }

    const prevJobId = this.lastTrackedJobId;
    const prevPhase = this.lastTrackedPhase;
    this.lastTrackedJobId = job.jobId;
    this.lastTrackedPhase = job.phase;

    if (prevJobId !== job.jobId || prevPhase === null || prevPhase === job.phase) {
      return;
    }

    if (prevPhase === 'cover_closed' && job.phase === 'cover_open') {
      this.stateStore.advanceTime(REPAIR_TIME_COSTS_MINUTES.openCover);
    } else if (prevPhase === 'cover_open' && job.phase === 'part_removed') {
      this.stateStore.advanceTime(REPAIR_TIME_COSTS_MINUTES.removePart);
    } else if (prevPhase === 'part_removed' && job.phase === 'part_installed') {
      this.stateStore.advanceTime(REPAIR_TIME_COSTS_MINUTES.installPart);
    } else if (prevPhase === 'part_installed' && job.phase === 'cover_closed_after') {
      this.stateStore.advanceTime(REPAIR_TIME_COSTS_MINUTES.closeCover);
    } else if (prevPhase === 'cover_closed_after' && job.phase === 'boot_success') {
      this.stateStore.advanceTime(REPAIR_TIME_COSTS_MINUTES.powerOn);
    }
  }

  private handleSleepRequested(): void {
    const state = this.stateStore.getState();
    if (state.dayPhase !== 'active') {
      return;
    }

    const job = state.activeRepair;
    const isMidDisassembly =
      job !== null && job.phase !== 'cover_closed' && job.phase !== 'paid';

    if (isMidDisassembly) {
      this.eventBus.emit('hud:toast', {
        message: STEP_15_STRINGS.sleepBlockedMidRepair,
      });
      return;
    }

    // If a job was just paid before the workbench cleared, clear it cleanly now.
    if (job?.phase === 'paid') {
      this.stateStore.setActiveRepair(null);
    }

    this.clearTimers();
    this.eventBus.emit('input:mode', { mode: 'focus' });
    this.stateStore.setDayPhase('sleeping');

    const snapshot = this.stateStore.getState();
    this.eventBus.emit('day:ended', {
      day: snapshot.day,
      earningsEur: snapshot.dailyLog.totalEarningsEur,
      repairsCompleted: snapshot.dailyLog.repairsCompleted,
    });

    // Step 1: fade to black (cinematic rest pause beside the bed).
    this.sleepTimerId = window.setTimeout(() => {
      this.sleepTimerId = null;

      // Step 2: open 3D Tagesbericht notebook after quiet bed pause.
      this.reportTimerId = window.setTimeout(() => {
        this.reportTimerId = null;
        const report = this.stateStore.prepareDayReport();
        this.eventBus.emit('report:open', { day: report.day });
      }, DAY_CYCLE_CONFIG.bedRestPauseMs);
    }, DAY_CYCLE_CONFIG.sleepFadeMs);
  }

  private handleReportClose(): void {
    const state = this.stateStore.getState();
    if (state.dayPhase !== 'report') {
      return;
    }

    this.clearTimers();

    // Carry unfinished cover_closed job forward without spawning an extra customer on top.
    const existingWaitingJob =
      state.activeRepair?.phase === 'cover_closed' ? state.activeRepair : null;

    if (existingWaitingJob) {
      this.stateStore.startNextDay(existingWaitingJob, 1);
      this.eventBus.emit('input:mode', { mode: 'explore' });
      this.eventBus.emit('hud:toast', {
        message: STEP_15_STRINGS.morningToastWaitingCustomer,
      });
      return;
    }

    const maxCustomersPerDay: number = DAY_CYCLE_CONFIG.maxCustomersPerDay;
    if (state.story.nebenjobUnlocked && maxCustomersPerDay >= 1) {
      const nextSerial = state.nextRepairSerial;
      const template = generateNextRepairJob(
        nextSerial,
        state.lastFaultyPart,
        state.lastCustomerName,
      );
      this.stateStore.startNextDay(createRepairJobState(template), 1, nextSerial + 1);
      this.eventBus.emit('input:mode', { mode: 'explore' });
      this.eventBus.emit('hud:toast', {
        message: STEP_15_STRINGS.morningToastNewCustomer,
      });
      return;
    }

    this.stateStore.startNextDay(null, 0);
    this.eventBus.emit('input:mode', { mode: 'explore' });
    this.eventBus.emit('hud:toast', {
      message: STEP_15_STRINGS.morningToastNoCustomer,
    });
  }

  private clearTimers(): void {
    if (this.sleepTimerId !== null) {
      window.clearTimeout(this.sleepTimerId);
      this.sleepTimerId = null;
    }
    if (this.reportTimerId !== null) {
      window.clearTimeout(this.reportTimerId);
      this.reportTimerId = null;
    }
  }

  public dispose(): void {
    this.clearTimers();
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
  }
}
