export const ENGINE_LIMITS = {
  maxPixelRatio: 1.5,
  maxDeltaSeconds: 0.05,
  maxDrawCalls: 100,
  maxTriangles: 150_000,
  maxTextureSize: 1024,
  targetFps: 55,
  perfSampleIntervalSeconds: 0.25,
} as const;

export const INITIAL_GAME_CONFIG = {
  startingMoneyEur: 280,
  startingDay: 1,
  startingTimeMinutes: 8 * 60,
  startingEnergy: 100,
  defaultLookSensitivity: 0.004,
  defaultShowPerfOverlay: true,
} as const;

export const DAY_CYCLE_CONFIG = {
  dayStartMinutes: 8 * 60,
  maxCustomersPerDay: 1,
  sleepFadeMs: 650,
  bedRestPauseMs: 520,
} as const;

/**
 * Activity-based game-time costs (minutes) for a full PC Nebenjob repair.
 * Total = 10 + 35 + 45 + 10 + 30 = 130 min (~2h 10m).
 */
export const REPAIR_TIME_COSTS_MINUTES = {
  openCover: 10,
  removePart: 35,
  installPart: 45,
  closeCover: 10,
  powerOn: 30,
} as const;

export type SceneId = 'boot' | 'wg-room';
