import type { RepairPartId, SparePartOption } from '../data/repairCatalog';
import { REPAIR_PART_ORDER } from '../data/repairCatalog';
import type { EventBus } from './EventBus';
import {
  createInitialGameState,
  type CompletedRepairRecord,
  type DailyLogState,
  type GameState,
  type RepairJobState,
  type StateStore,
} from './StateStore';

export const SAVE_STORAGE_KEY = 'mein-weg-v2-save';
export const SAVE_BACKUP_KEY = 'mein-weg-v2-save-backup';
export const SAVE_SCHEMA_VERSION = 1;
const SAVE_DEBOUNCE_MS = 180;

interface SavePayloadV1 {
  readonly schemaVersion: 1;
  readonly moneyEur: number;
  readonly day: number;
  readonly timeMinutes: number;
  readonly repairsCompleted: number;
  readonly customersToday: number;
  readonly nextRepairSerial: number;
  readonly lastFaultyPart: RepairPartId;
  readonly lastCustomerName: string;
  readonly paidJobIds: readonly string[];
  readonly dailyLog: DailyLogState;
  readonly story: {
    readonly nebenjobUnlocked: boolean;
  };
  readonly activeRepair: RepairJobState | null;
  readonly settings: {
    readonly lookSensitivity: number;
  };
}

type MigrationFn = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Sequential schema migrations pipeline (v1 -> v2 -> ...).
 * Empty for schemaVersion = 1, ready for future versions.
 */
const MIGRATIONS: Partial<Record<number, MigrationFn>> = {};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPartId(value: unknown): value is RepairPartId {
  return typeof value === 'string' && REPAIR_PART_ORDER.includes(value as RepairPartId);
}

function parseCompletedJobs(value: unknown): CompletedRepairRecord[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const parsed: CompletedRepairRecord[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { jobId, customerName, sourceLabel, faultyPart, rewardEur } = item;
    if (
      typeof jobId !== 'string' ||
      typeof customerName !== 'string' ||
      typeof sourceLabel !== 'string' ||
      !isPartId(faultyPart) ||
      typeof rewardEur !== 'number' ||
      !Number.isFinite(rewardEur)
    ) {
      return null;
    }
    parsed.push({ jobId, customerName, sourceLabel, faultyPart, rewardEur });
  }

  return parsed;
}

function parseSpareOptions(value: unknown): SparePartOption[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const options: SparePartOption[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { index, spareId, part, spec, label, isWrongSpecDecoy } = item;
    if (
      typeof index !== 'number' ||
      typeof spareId !== 'string' ||
      !isPartId(part) ||
      typeof spec !== 'string' ||
      typeof label !== 'string' ||
      typeof isWrongSpecDecoy !== 'boolean'
    ) {
      return null;
    }
    options.push({ index, spareId, part, spec, label, isWrongSpecDecoy });
  }

  return options;
}

function normalizeLoadedRepair(
  raw: unknown,
  paidJobIds: readonly string[],
): RepairJobState | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (!isRecord(raw)) {
    return null;
  }

  const {
    jobId,
    customerName,
    sourceLabel,
    deviceLabel,
    symptomHint,
    faultyPart,
    requiredSpec,
    wrongSpec,
    rewardEur,
    phase,
    spareOptions,
  } = raw;

  if (
    typeof jobId !== 'string' ||
    typeof customerName !== 'string' ||
    typeof sourceLabel !== 'string' ||
    typeof deviceLabel !== 'string' ||
    typeof symptomHint !== 'string' ||
    !isPartId(faultyPart) ||
    typeof requiredSpec !== 'string' ||
    typeof wrongSpec !== 'string' ||
    typeof rewardEur !== 'number' ||
    !Number.isFinite(rewardEur)
  ) {
    return null;
  }

  // Never reload an already-paid job onto the workbench.
  if (paidJobIds.includes(jobId) || phase === 'paid' || phase === 'boot_success') {
    return null;
  }

  const parsedSpares = parseSpareOptions(spareOptions);
  if (!parsedSpares || parsedSpares.length === 0) {
    return null;
  }

  // Unfinished jobs always reset cleanly to `cover_closed` on load to prevent inconsistent 3D state.
  return {
    jobId,
    customerName,
    sourceLabel,
    deviceLabel,
    symptomHint,
    faultyPart,
    requiredSpec,
    wrongSpec,
    rewardEur,
    phase: 'cover_closed',
    inspectedPart: null,
    selectedSpareIndex: null,
    installedPart: null,
    installedSpareId: null,
    installedSpec: null,
    spareOptions: parsedSpares,
  };
}

function parseSaveV1ToGameState(data: Record<string, unknown>): GameState | null {
  const {
    moneyEur,
    day,
    timeMinutes,
    repairsCompleted,
    customersToday,
    nextRepairSerial,
    lastFaultyPart,
    lastCustomerName,
    paidJobIds,
    dailyLog,
    story,
    activeRepair,
    settings,
  } = data;

  if (
    typeof moneyEur !== 'number' ||
    !Number.isFinite(moneyEur) ||
    typeof day !== 'number' ||
    !Number.isFinite(day) ||
    day < 1 ||
    typeof timeMinutes !== 'number' ||
    !Number.isFinite(timeMinutes) ||
    typeof repairsCompleted !== 'number' ||
    !Number.isFinite(repairsCompleted) ||
    typeof customersToday !== 'number' ||
    !Number.isFinite(customersToday) ||
    typeof nextRepairSerial !== 'number' ||
    !Number.isFinite(nextRepairSerial) ||
    !isPartId(lastFaultyPart) ||
    typeof lastCustomerName !== 'string' ||
    !Array.isArray(paidJobIds) ||
    !paidJobIds.every((id): id is string => typeof id === 'string') ||
    !isRecord(dailyLog) ||
    !isRecord(story) ||
    typeof story.nebenjobUnlocked !== 'boolean' ||
    !isRecord(settings) ||
    typeof settings.lookSensitivity !== 'number' ||
    !Number.isFinite(settings.lookSensitivity)
  ) {
    return null;
  }

  const logCount = dailyLog.repairsCompleted;
  const logEarnings = dailyLog.totalEarningsEur;
  const logJobs = parseCompletedJobs(dailyLog.completedJobs);
  if (
    typeof logCount !== 'number' ||
    !Number.isFinite(logCount) ||
    typeof logEarnings !== 'number' ||
    !Number.isFinite(logEarnings) ||
    !logJobs
  ) {
    return null;
  }

  const base = createInitialGameState();
  const clampedSens = Math.min(0.012, Math.max(0.001, settings.lookSensitivity));

  return {
    ...base,
    moneyEur,
    day: Math.floor(day),
    timeMinutes: Math.max(0, Math.min(23 * 60 + 59, Math.floor(timeMinutes))),
    // Always boot into `active` so refresh during sleep/report can never soft-lock the game.
    dayPhase: 'active',
    reportSnapshot: null,
    repairsCompleted: Math.max(0, Math.floor(repairsCompleted)),
    customersToday: Math.max(0, Math.floor(customersToday)),
    nextRepairSerial: Math.max(2, Math.floor(nextRepairSerial)),
    lastFaultyPart,
    lastCustomerName,
    paidJobIds: [...paidJobIds],
    dailyLog: {
      repairsCompleted: Math.max(0, Math.floor(logCount)),
      totalEarningsEur: logEarnings,
      completedJobs: logJobs,
    },
    story: {
      nebenjobUnlocked: story.nebenjobUnlocked,
    },
    activeRepair: normalizeLoadedRepair(activeRepair, paidJobIds),
    settings: {
      ...base.settings,
      lookSensitivity: clampedSens,
    },
  };
}

function buildPayload(state: GameState): SavePayloadV1 {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    moneyEur: state.moneyEur,
    day: state.day,
    timeMinutes: state.timeMinutes,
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
    activeRepair: state.activeRepair
      ? {
          ...state.activeRepair,
          spareOptions: state.activeRepair.spareOptions.map((item) => ({ ...item })),
        }
      : null,
    settings: {
      lookSensitivity: state.settings.lookSensitivity,
    },
  };
}

function backupRawSave(raw: string): void {
  try {
    window.localStorage.setItem(SAVE_BACKUP_KEY, raw);
  } catch (error) {
    console.warn('Failed to back up corrupted save:', error);
  }
}

export interface LoadSaveResult {
  readonly state: GameState;
  readonly recoveredFromCorrupt: boolean;
}

/**
 * Loads persisted state from localStorage through sequential version migrations.
 * Backs up corrupt or unknown-version payloads and falls back safely.
 */
export function loadSavedGameState(): LoadSaveResult {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
  } catch {
    return { state: createInitialGameState(), recoveredFromCorrupt: false };
  }

  if (raw === null) {
    return { state: createInitialGameState(), recoveredFromCorrupt: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    backupRawSave(raw);
    return { state: createInitialGameState(), recoveredFromCorrupt: true };
  }

  if (!isRecord(parsed) || typeof parsed.schemaVersion !== 'number') {
    backupRawSave(raw);
    return { state: createInitialGameState(), recoveredFromCorrupt: true };
  }

  let currentVersion = Math.floor(parsed.schemaVersion);
  let currentData: Record<string, unknown> = parsed;

  if (currentVersion < 1 || currentVersion > SAVE_SCHEMA_VERSION) {
    backupRawSave(raw);
    return { state: createInitialGameState(), recoveredFromCorrupt: true };
  }

  while (currentVersion < SAVE_SCHEMA_VERSION) {
    const migrate = MIGRATIONS[currentVersion];
    if (!migrate) {
      backupRawSave(raw);
      return { state: createInitialGameState(), recoveredFromCorrupt: true };
    }
    currentData = migrate(currentData);
    currentVersion += 1;
  }

  const hydrated = parseSaveV1ToGameState(currentData);
  if (!hydrated) {
    backupRawSave(raw);
    return { state: createInitialGameState(), recoveredFromCorrupt: true };
  }

  return { state: hydrated, recoveredFromCorrupt: false };
}

/**
 * Versioned localStorage persistence with debounced writes on key events
 * and immediate flush on visibilitychange / pagehide.
 */
export class SaveSystem {
  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly unsubs: (() => void)[] = [];
  private debounceTimerId: number | null = null;
  private lastSavedSensitivity: number;

  public constructor(eventBus: EventBus, stateStore: StateStore) {
    this.eventBus = eventBus;
    this.stateStore = stateStore;
    this.lastSavedSensitivity = stateStore.getState().settings.lookSensitivity;

    this.unsubs.push(
      this.eventBus.on('repair:completed', () => {
        this.scheduleSave();
      }),
      this.eventBus.on('day:ended', () => {
        this.scheduleSave();
      }),
      this.eventBus.on('report:close', () => {
        this.flushSave();
      }),
      this.eventBus.on('story:toggleNebenjob', () => {
        this.scheduleSave();
      }),
      this.eventBus.on('app:visibility', ({ hidden }) => {
        if (hidden) {
          this.flushSave();
        }
      }),
      this.eventBus.on('save:reset', () => {
        this.clearAndReload();
      }),
      this.stateStore.subscribe((next) => {
        if (next.settings.lookSensitivity !== this.lastSavedSensitivity) {
          this.lastSavedSensitivity = next.settings.lookSensitivity;
          this.scheduleSave();
        }
      }),
    );
  }

  public scheduleSave(): void {
    if (this.debounceTimerId !== null) {
      window.clearTimeout(this.debounceTimerId);
    }

    this.debounceTimerId = window.setTimeout(() => {
      this.debounceTimerId = null;
      this.writeNow();
    }, SAVE_DEBOUNCE_MS);
  }

  public flushSave(): void {
    if (this.debounceTimerId !== null) {
      window.clearTimeout(this.debounceTimerId);
      this.debounceTimerId = null;
    }
    this.writeNow();
  }

  private writeNow(): void {
    const payload = buildPayload(this.stateStore.getState());
    try {
      window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
      this.eventBus.emit('save:written', { schemaVersion: SAVE_SCHEMA_VERSION });
    } catch (error) {
      console.warn('Failed to persist game state:', error);
    }
  }

  private clearAndReload(): void {
    if (this.debounceTimerId !== null) {
      window.clearTimeout(this.debounceTimerId);
      this.debounceTimerId = null;
    }
    try {
      window.localStorage.removeItem(SAVE_STORAGE_KEY);
    } catch (error) {
      console.warn('Failed to clear save data:', error);
    }
    window.location.reload();
  }

  public dispose(): void {
    if (this.debounceTimerId !== null) {
      window.clearTimeout(this.debounceTimerId);
      this.debounceTimerId = null;
    }
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
  }
}
