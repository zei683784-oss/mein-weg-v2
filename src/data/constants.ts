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

export type SceneId = 'boot' | 'wg-room';
