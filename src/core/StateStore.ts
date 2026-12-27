import { DAY_CYCLE_CONFIG, INITIAL_GAME_CONFIG, type SceneId } from '../data/constants';
import {
  buildSpareTrayOptions,
  INITIAL_REPAIR_JOB,
  type RepairJobTemplate,
  type RepairPartId,
  type SparePartOption,
} from '../data/repairCatalog';

/**
 * Pure JSON-serializable application state (Single Source of Truth).
 * Never store Three.js instances, class instances, functions, Maps, or Sets here.
 */
export interface GameSettingsState {
  readonly lookSensitivity: number;
  readonly showPerfOverlay: boolean;
}

export interface StoryFlagsState {
  /**
   * Temporary default `true` until Betrieb / first Ausbildung day is implemented.
   * When `false`, Nebenjob PC & spare parts are hidden and workbench gives no jobs.
   */
  readonly nebenjobUnlocked: boolean;
}

export type RepairPhase =
  | 'cover_closed'
  | 'cover_open'
  | 'part_removed'
  | 'part_installed'
  | 'cover_closed_after'
  | 'boot_success'
  | 'paid';

export type DayPhase = 'active' | 'sleeping' | 'report';

export interface RepairJobState {
  readonly jobId: string;
  readonly customerName: string;
  readonly sourceLabel: string;
  readonly deviceLabel: string;
  readonly symptomHint: string;
  readonly faultyPart: RepairPartId;
  readonly requiredSpec: string;
  readonly wrongSpec: string;
  readonly rewardEur: number;
  readonly phase: RepairPhase;
  readonly inspectedPart: RepairPartId | null;
  readonly selectedSpareIndex: number | null;
  readonly installedPart: RepairPartId | null;
  readonly installedSpareId: string | null;
  readonly installedSpec: string | null;
  readonly spareOptions: readonly SparePartOption[];
}

export interface CompletedRepairRecord {
  readonly jobId: string;
  readonly customerName: string;
  readonly sourceLabel: string;
  readonly faultyPart: RepairPartId;
  readonly rewardEur: number;
}

export interface DailyLogState {
  readonly repairsCompleted: number;
  readonly totalEarningsEur: number;
  readonly completedJobs: readonly CompletedRepairRecord[];
}

export interface TagesberichtSnapshot {
  readonly day: number;
  readonly repairsCompleted: number;
  readonly totalEarningsEur: number;
  readonly completedJobs: readonly CompletedRepairRecord[];
  readonly newBalanceEur: number;
  readonly hasWaitingCustomer: boolean;
  readonly waitingCustomerName: string | null;
  readonly waitingCustomerSource: string | null;
}

export interface GameState {
  readonly moneyEur: number;
  readonly day: number;
  readonly timeMinutes: number;
  readonly energy: number;
  readonly activeScene: SceneId;
  readonly dayPhase: DayPhase;
  readonly reportSnapshot: TagesberichtSnapshot | null;
  readonly repairsCompleted: number;
  readonly customersToday: number;
  readonly nextRepairSerial: number;
  readonly lastFaultyPart: RepairPartId;
  readonly lastCustomerName: string;
  readonly paidJobIds: readonly string[];
  readonly dailyLog: DailyLogState;
  readonly story: StoryFlagsState;
  readonly activeRepair: RepairJobState | null;
  readonly settings: GameSettingsState;
}

type StateListener = (next: GameState, prev: GameState) => void;

export function createRepairJobState(template: RepairJobTemplate): RepairJobState {
  return {
    jobId: template.jobId,
    customerName: template.customerName,
    sourceLabel: template.sourceLabel,
    deviceLabel: template.deviceLabel,
    symptomHint: template.symptomHint,
    faultyPart: template.faultyPart,
    requiredSpec: template.requiredSpec,
    wrongSpec: template.wrongSpec,
    rewardEur: template.rewardEur,
    phase: 'cover_closed',
    inspectedPart: null,
    selectedSpareIndex: null,
    installedPart: null,
    installedSpareId: null,
    installedSpec: null,
    spareOptions: buildSpareTrayOptions(
      template.jobId,
      template.faultyPart,
      template.requiredSpec,
      template.wrongSpec,
    ),
  };
}

export function createInitialGameState(): GameState {
  return {
    moneyEur: INITIAL_GAME_CONFIG.startingMoneyEur,
    day: INITIAL_GAME_CONFIG.startingDay,
    timeMinutes: INITIAL_GAME_CONFIG.startingTimeMinutes,
    energy: INITIAL_GAME_CONFIG.startingEnergy,
    activeScene: 'wg-room',
    dayPhase: 'active',
    reportSnapshot: null,
    repairsCompleted: 0,
    customersToday: 1,
    nextRepairSerial: 2,
    lastFaultyPart: INITIAL_REPAIR_JOB.faultyPart,
    lastCustomerName: INITIAL_REPAIR_JOB.customerName,
    paidJobIds: [],
    dailyLog: {
      repairsCompleted: 0,
      totalEarningsEur: 0,
      completedJobs: [],
    },
    story: {
      nebenjobUnlocked: true,
    },
    activeRepair: createRepairJobState(INITIAL_REPAIR_JOB),
    settings: {
      lookSensitivity: INITIAL_GAME_CONFIG.defaultLookSensitivity,
      showPerfOverlay: INITIAL_GAME_CONFIG.defaultShowPerfOverlay,
    },
  };
}

function cloneRepair(repair: RepairJobState | null): RepairJobState | null {
  if (!repair) {
    return null;
  }
  return {
    ...repair,
    spareOptions: repair.spareOptions.map((item) => ({ ...item })),
  };
}

function cloneReport(report: TagesberichtSnapshot | null): TagesberichtSnapshot | null {
  if (!report) {
    return null;
  }
  return {
    ...report,
    completedJobs: report.completedJobs.map((record) => ({ ...record })),
  };
}

function cloneState(state: GameState): GameState {
  return {
    moneyEur: state.moneyEur,
    day: state.day,
    timeMinutes: state.timeMinutes,
    energy: state.energy,
    activeScene: state.activeScene,
    dayPhase: state.dayPhase,
    reportSnapshot: cloneReport(state.reportSnapshot),
    repairsCompleted: state.repairsCompleted,
    customersToday: state.customersToday,
    nextRepairSerial: state.nextRepairSerial,
    lastFaultyPart: state.lastFaultyPart,
    lastCustomerName: state.lastCustomerName,
    paidJobIds: [...state.paidJobIds],
    dailyLog: {
      repairsCompleted: state.dailyLog.repairsCompleted,
      totalEarningsEur: state.dailyLog.totalEarningsEur,
      completedJobs: state.dailyLog.completedJobs.map((record) => ({ ...record })),
    },
    story: {
      nebenjobUnlocked: state.story.nebenjobUnlocked,
    },
    activeRepair: cloneRepair(state.activeRepair),
    settings: {
      lookSensitivity: state.settings.lookSensitivity,
      showPerfOverlay: state.settings.showPerfOverlay,
    },
  };
}

export class StateStore {
  private state: GameState;
  private readonly listeners = new Set<StateListener>();

  public constructor(initialState: GameState = createInitialGameState()) {
    this.state = cloneState(initialState);
  }

  public getState(): GameState {
    return cloneState(this.state);
  }

  public update(updater: (current: GameState) => GameState): void {
    const prev = this.state;
    const next = cloneState(updater(cloneState(prev)));
    this.state = next;

    for (const listener of Array.from(this.listeners)) {
      listener(cloneState(next), cloneState(prev));
    }
  }

  public setActiveScene(sceneId: SceneId): void {
    if (this.state.activeScene === sceneId) {
      return;
    }

    this.update((current) => ({
      ...current,
      activeScene: sceneId,
    }));
  }

  public setDayPhase(dayPhase: DayPhase): void {
    if (this.state.dayPhase === dayPhase) {
      return;
    }

    this.update((current) => ({
      ...current,
      dayPhase,
    }));
  }

  public advanceTime(minutes: number): void {
    if (minutes <= 0) {
      return;
    }

    this.update((current) => ({
      ...current,
      timeMinutes: Math.min(23 * 60 + 59, current.timeMinutes + Math.round(minutes)),
    }));
  }

  public prepareDayReport(): TagesberichtSnapshot {
    const s = this.state;
    const waitingJob = s.activeRepair?.phase === 'cover_closed' ? s.activeRepair : null;

    const snapshot: TagesberichtSnapshot = {
      day: s.day,
      repairsCompleted: s.dailyLog.repairsCompleted,
      totalEarningsEur: s.dailyLog.totalEarningsEur,
      completedJobs: s.dailyLog.completedJobs.map((record) => ({ ...record })),
      newBalanceEur: s.moneyEur,
      hasWaitingCustomer: waitingJob !== null,
      waitingCustomerName: waitingJob ? waitingJob.customerName : null,
      waitingCustomerSource: waitingJob ? waitingJob.sourceLabel : null,
    };

    this.update((current) => ({
      ...current,
      dayPhase: 'report',
      reportSnapshot: snapshot,
    }));

    return snapshot;
  }

  public startNextDay(
    nextJob: RepairJobState | null,
    customersToday: number,
    nextSerial?: number,
  ): void {
    this.update((current) => ({
      ...current,
      day: current.day + 1,
      timeMinutes: DAY_CYCLE_CONFIG.dayStartMinutes,
      dayPhase: 'active',
      reportSnapshot: null,
      customersToday,
      nextRepairSerial: nextSerial ?? current.nextRepairSerial,
      lastFaultyPart: nextJob ? nextJob.faultyPart : current.lastFaultyPart,
      lastCustomerName: nextJob ? nextJob.customerName : current.lastCustomerName,
      dailyLog: {
        repairsCompleted: 0,
        totalEarningsEur: 0,
        completedJobs: [],
      },
      activeRepair: cloneRepair(nextJob),
    }));
  }

  public setNebenjobUnlocked(unlocked: boolean): void {
    if (this.state.story.nebenjobUnlocked === unlocked) {
      return;
    }

    this.update((current) => ({
      ...current,
      story: {
        ...current.story,
        nebenjobUnlocked: unlocked,
      },
    }));
  }

  public setActiveRepair(repair: RepairJobState | null, nextSerial?: number): void {
    this.update((current) => ({
      ...current,
      activeRepair: cloneRepair(repair),
      nextRepairSerial: nextSerial ?? current.nextRepairSerial,
      lastFaultyPart: repair ? repair.faultyPart : current.lastFaultyPart,
      lastCustomerName: repair ? repair.customerName : current.lastCustomerName,
    }));
  }

  public updateActiveRepair(updater: (current: RepairJobState) => RepairJobState): void {
    if (!this.state.activeRepair) {
      return;
    }

    this.update((current) => ({
      ...current,
      activeRepair: current.activeRepair ? updater(current.activeRepair) : null,
    }));
  }

  /**
   * Idempotent payout settlement (0-Button Money rule).
   * Pays out ONLY when job matches activeRepair, phase === 'boot_success', and jobId is unpaid.
   */
  public settleRepairPayout(jobId: string): boolean {
    const job = this.state.activeRepair;
    if (job?.jobId !== jobId || job.phase !== 'boot_success') {
      return false;
    }
    if (this.state.paidJobIds.includes(jobId)) {
      return false;
    }

    const record: CompletedRepairRecord = {
      jobId: job.jobId,
      customerName: job.customerName,
      sourceLabel: job.sourceLabel,
      faultyPart: job.faultyPart,
      rewardEur: job.rewardEur,
    };

    this.update((current) => ({
      ...current,
      moneyEur: current.moneyEur + job.rewardEur,
      repairsCompleted: current.repairsCompleted + 1,
      paidJobIds: [...current.paidJobIds, job.jobId],
      dailyLog: {
        repairsCompleted: current.dailyLog.repairsCompleted + 1,
        totalEarningsEur: current.dailyLog.totalEarningsEur + job.rewardEur,
        completedJobs: [...current.dailyLog.completedJobs, record],
      },
      activeRepair: current.activeRepair
        ? {
            ...current.activeRepair,
            phase: 'paid',
          }
        : null,
    }));

    return true;
  }

  public setPerfOverlayVisible(visible: boolean): void {
    if (this.state.settings.showPerfOverlay === visible) {
      return;
    }

    this.update((current) => ({
      ...current,
      settings: {
        ...current.settings,
        showPerfOverlay: visible,
      },
    }));
  }

  public togglePerfOverlay(): void {
    this.setPerfOverlayVisible(!this.state.settings.showPerfOverlay);
  }

  public setLookSensitivity(sensitivity: number): void {
    const clamped = Math.min(0.012, Math.max(0.001, sensitivity));
    if (this.state.settings.lookSensitivity === clamped) {
      return;
    }

    this.update((current) => ({
      ...current,
      settings: {
        ...current.settings,
        lookSensitivity: clamped,
      },
    }));
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  public select<T>(
    selector: (state: GameState) => T,
    onChange: (value: T) => void,
  ): () => void {
    let lastValue = selector(this.getState());
    onChange(lastValue);

    return this.subscribe((next) => {
      const nextValue = selector(next);
      if (!Object.is(lastValue, nextValue)) {
        lastValue = nextValue;
        onChange(nextValue);
      }
    });
  }

  public clearListeners(): void {
    this.listeners.clear();
  }
}
