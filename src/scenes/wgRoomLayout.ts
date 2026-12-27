/**
 * Single source of truth for WG room dimensions, window opening,
 * and AABB collision boxes shared by WgRoomScene and PlayerController.
 */
export interface Aabb2D {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export const WG_ROOM = {
  minX: -2.6,
  maxX: 2.6,
  minZ: -2.2,
  maxZ: 2.2,
  width: 5.2,
  depth: 4.4,
  height: 2.8,
  wallThickness: 0.18,
} as const;

export const WG_WINDOW_OPENING = {
  minZ: -0.95,
  maxZ: 0.75,
  minY: 0.95,
  maxY: 2.25,
} as const;

export const WG_PLAYER_CONFIG = {
  eyeHeight: 1.58,
  radius: 0.28,
  walkSpeed: 2.15,
  maxPitchRad: 1.22,
  spawnX: 0.15,
  spawnZ: 0.85,
  spawnYaw: 0.08,
  spawnPitch: -0.1,
} as const;

export const WG_OBSTACLES: readonly Aabb2D[] = [
  // Wardrobe (Kleiderschrank) in North-West corner
  { id: 'wardrobe', minX: -2.49, maxX: -1.43, minZ: -2.16, maxZ: -1.6 },
  // PC repair workbench (interact_workbench)
  { id: 'workbench', minX: -0.675, maxX: 1.175, minZ: -2.17, maxZ: -1.39 },
  // Student desk chair (with small margin for rotation)
  { id: 'desk_chair', minX: -0.45, maxX: 0.09, minZ: -1.23, maxZ: -0.69 },
  // Single WG bed (interact_bed)
  { id: 'bed', minX: 1.51, maxX: 2.55, minZ: -0.12, maxZ: 1.96 },
  // Nightstand beside the bed
  { id: 'nightstand', minX: 2.01, maxX: 2.47, minZ: -0.73, maxZ: -0.31 },
  // Ribbed German Heizkörper under the Kipp window
  { id: 'radiator', minX: -2.6, maxX: -2.38, minZ: -1.0, maxZ: 0.78 },
  // Corner cardboard parcel box
  { id: 'parcel_box', minX: 1.56, maxX: 2.08, minZ: -2.0, maxZ: -1.56 },
  // Student backpack leaning in South-West corner
  { id: 'backpack', minX: -2.42, maxX: -1.98, minZ: 1.68, maxZ: 2.08 },
];
