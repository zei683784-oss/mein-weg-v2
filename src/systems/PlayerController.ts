import type { PerspectiveCamera } from 'three';
import type { InputManager } from '../core/InputManager';
import type { Aabb2D } from '../scenes/wgRoomLayout';
import { WG_OBSTACLES, WG_PLAYER_CONFIG, WG_ROOM } from '../scenes/wgRoomLayout';

/**
 * First-person camera controller reading exclusively from InputManager.
 * Enforces pitch clamp and axis-separated AABB sliding collision against walls and furniture.
 */
export class PlayerController {
  private readonly camera: PerspectiveCamera;
  private readonly input: InputManager;
  private x: number;
  private z: number;
  private yaw: number;
  private pitch: number;

  public constructor(camera: PerspectiveCamera, input: InputManager) {
    this.camera = camera;
    this.input = input;

    this.x = WG_PLAYER_CONFIG.spawnX;
    this.z = WG_PLAYER_CONFIG.spawnZ;
    this.yaw = WG_PLAYER_CONFIG.spawnYaw;
    this.pitch = WG_PLAYER_CONFIG.spawnPitch;

    this.camera.rotation.order = 'YXZ';
    this.applyTransform();
  }

  public resetPose(): void {
    this.x = WG_PLAYER_CONFIG.spawnX;
    this.z = WG_PLAYER_CONFIG.spawnZ;
    this.yaw = WG_PLAYER_CONFIG.spawnYaw;
    this.pitch = WG_PLAYER_CONFIG.spawnPitch;
    this.applyTransform();
  }

  public update(dtSeconds: number): void {
    const look = this.input.consumeLookDelta();
    if (look.dx !== 0 || look.dy !== 0) {
      this.yaw -= look.dx;
      this.pitch = Math.max(
        -WG_PLAYER_CONFIG.maxPitchRad,
        Math.min(WG_PLAYER_CONFIG.maxPitchRad, this.pitch - look.dy),
      );
    }

    const move = this.input.getMove();
    if (move.x !== 0 || move.y !== 0) {
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);

      // Forward is (-sinY, -cosY); right is (cosY, -sinY) for Three.js Y-up right-handed camera.
      const dirX = -sinY * move.y + cosY * move.x;
      const dirZ = -cosY * move.y - sinY * move.x;
      const step = WG_PLAYER_CONFIG.walkSpeed * dtSeconds;

      const targetX = this.x + dirX * step;
      if (this.canStandAt(targetX, this.z)) {
        this.x = targetX;
      }

      const targetZ = this.z + dirZ * step;
      if (this.canStandAt(this.x, targetZ)) {
        this.z = targetZ;
      }
    }

    this.applyTransform();
  }

  private canStandAt(x: number, z: number): boolean {
    const r = WG_PLAYER_CONFIG.radius;

    if (
      x - r < WG_ROOM.minX ||
      x + r > WG_ROOM.maxX ||
      z - r < WG_ROOM.minZ ||
      z + r > WG_ROOM.maxZ
    ) {
      return false;
    }

    for (const box of WG_OBSTACLES) {
      if (intersectsCircleAabb(x, z, r, box)) {
        return false;
      }
    }

    return true;
  }

  private applyTransform(): void {
    this.camera.position.set(this.x, WG_PLAYER_CONFIG.eyeHeight, this.z);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
  }
}

function intersectsCircleAabb(
  cx: number,
  cz: number,
  radius: number,
  box: Aabb2D,
): boolean {
  const closestX = Math.max(box.minX, Math.min(cx, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(cz, box.maxZ));
  const dx = cx - closestX;
  const dz = cz - closestZ;
  return dx * dx + dz * dz < radius * radius;
}
