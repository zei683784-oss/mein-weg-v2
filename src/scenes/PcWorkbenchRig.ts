import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Raycaster,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Intersection,
  type Object3D,
  type PerspectiveCamera,
} from 'three';
import type { EventBus } from '../core/EventBus';
import type { FocusGesture, InputManager } from '../core/InputManager';
import type { ResourceTracker } from '../core/ResourceTracker';
import type { RepairJobState, RepairPhase, StateStore } from '../core/StateStore';
import type { RepairPartId } from '../data/repairCatalog';
import { getRepairPhaseEligibility } from '../systems/RepairSystem';
import { ColorGeometryBatch } from './geometryBatch';

interface PartEntry {
  readonly id: RepairPartId;
  readonly mesh: Mesh;
  readonly material: MeshStandardMaterial;
  readonly baseEmissive: Color;
  readonly baseIntensity: number;
  readonly homePos: Vector3;
  readonly removedPos: Vector3;
  readonly ledOffset: Vector3;
  readonly baseRotX: number;
  readonly removedRotX: number;
  shakeTimer: number;
}

interface SpareSlotEntry {
  readonly index: number;
  readonly mesh: Mesh;
  readonly hitboxMesh: Mesh;
  readonly material: MeshStandardMaterial;
  readonly basePos: Vector3;
  readonly liftedPos: Vector3;
  readonly baseColor: Color;
  readonly decoyColor: Color;
  readonly goodColor: Color;
  spareId: string;
  partId: RepairPartId;
  isWrongSpecDecoy: boolean;
  shakeTimer: number;
  snapPulseTimer: number;
}

const INSPECT_HIGHLIGHT_COLOR = new Color('#38bdf8');
const INSPECT_HIGHLIGHT_INTENSITY = 0.28;
const SPARE_SELECTED_COLOR = new Color('#38bdf8');
const FAULT_LED_BASE_COLOR = new Color('#ef4444');
const POWER_READY_COLOR = new Color('#38bdf8');
const POWER_ON_COLOR = new Color('#22c55e');
const POWER_IDLE_COLOR = new Color('#64748b');
const HEALTHY_TINT_COLOR = new Color('#ffffff');
const REMOVED_DEAD_TINT = new Color('#8c96a3');

const ANIM_SPEED = 7.6;
const DOOR_SWING_SPEED = 2.6;
/** Opens outward (+Z) and left (-X) around the vertical left hinge (~102 deg). */
const DOOR_OPEN_ANGLE_RAD = -1.78;
const SHAKE_DURATION = 0.36;
const SNAP_PULSE_DURATION = 0.28;

// Spacious 2x3 grid coordinates inside slotGroup local space (right edge of desk = +0.495)
const TRAY_CENTER_X = 0.365;
const TRAY_CENTER_Z = 0.03;
const SPARE_GRID_COORDS: readonly (readonly [number, number])[] = [
  [0.31, -0.105], // back-left
  [0.42, -0.105], // back-right
  [0.31, 0.025], // mid-left
  [0.42, 0.025], // mid-right
  [0.365, 0.155], // front-center
];

function getTrayScaleForPart(part: RepairPartId): number {
  switch (part) {
    case 'gpu':
      return 0.4;
    case 'psu':
      return 0.46;
    case 'ram':
      return 0.56;
    case 'ssd':
      return 0.56;
  }
}

function isDebugModeEnabled(): boolean {
  return new URLSearchParams(window.location.search).get('debug') === '1';
}

function createMergedGeometry(
  batch: ColorGeometryBatch,
  tracker: ResourceTracker,
  name: string,
): BufferGeometry {
  const tempMat = new MeshStandardMaterial({ vertexColors: true });
  const tempMesh = batch.buildMesh(name, tempMat, tracker, false, false);
  tempMat.dispose();
  if (!tempMesh) {
    throw new Error(`Failed to create reusable geometry: ${name}`);
  }
  return tempMesh.geometry;
}

/**
 * Reusable 3D PC tower, left-hinged side door (~102 deg outward-left), 4 internal parts,
 * 3D power button, BIOS boot monitor (single CanvasTexture), ghost install target,
 * and spacious 2x3 Spare Parts Tray with non-overlapping invisible hitboxes (0 extra Draw Calls).
 * Zero direct DOM pointer listeners; all gestures come from InputManager.
 */
export class PcWorkbenchRig {
  public readonly group = new Group();
  public readonly exploreRaycastMeshes: Mesh[] = [];

  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly camera: PerspectiveCamera;
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2(0, 0);
  private readonly hits: Intersection[] = [];
  private readonly gesture: FocusGesture = { kind: 'none', ndcX: 0, ndcY: 0 };
  private readonly tempVec = new Vector3();

  private readonly activeRaycastTargets: Object3D[] = [];
  private readonly objectToPart = new Map<Object3D, RepairPartId>();
  private readonly objectToSpareIndex = new Map<Object3D, number>();
  private readonly parts = new Map<RepairPartId, PartEntry>();
  private readonly spareSlots: SpareSlotEntry[] = [];
  private readonly partGeometries: Record<RepairPartId, BufferGeometry>;
  private readonly unsubs: (() => void)[] = [];

  private readonly sideCoverPivot = new Group();
  private readonly sideCoverMesh: Mesh;
  private readonly sideCoverHitbox: Mesh;
  private readonly spareHitboxMat: MeshBasicMaterial;
  private readonly coverHitboxMat: MeshBasicMaterial;
  private doorProgress = 0;
  private hitboxesDebugVisible = false;

  private readonly faultLedMesh: Mesh;
  private readonly faultLedMat: MeshStandardMaterial;

  private readonly powerButtonMesh: Mesh;
  private readonly powerButtonMat: MeshStandardMaterial;

  private readonly installGuideMesh: Mesh;
  private readonly installGuideMat: MeshBasicMaterial;

  private readonly monitorCanvas: HTMLCanvasElement;
  private readonly monitorCtx: CanvasRenderingContext2D | null;
  private readonly monitorTexture: CanvasTexture;
  private lastMonitorBootState: 'idle' | 'ok' | null = null;

  private animTime = 0;
  private activeJob: RepairJobState | null = null;
  private lastJobId: string | null = null;
  private lastPhase: RepairPhase = 'cover_closed';

  public constructor(
    tracker: ResourceTracker,
    camera: PerspectiveCamera,
    eventBus: EventBus,
    stateStore: StateStore,
    baseMatteMat: MeshStandardMaterial,
    baseMetalMat: MeshStandardMaterial,
  ) {
    this.camera = camera;
    this.eventBus = eventBus;
    this.stateStore = stateStore;
    this.group.name = 'pc_workbench_rig';

    this.raycaster.near = 0.05;
    this.raycaster.far = 3.0;

    // Invisible materials (material.visible = false skips WebGL draw call while staying raycastable!)
    this.spareHitboxMat = tracker.track(
      new MeshBasicMaterial({
        color: '#22d3ee',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        visible: false,
      }),
    );
    this.coverHitboxMat = tracker.track(
      new MeshBasicMaterial({
        color: '#f59e0b',
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        visible: false,
      }),
    );

    // Pre-build reusable part geometries once for both PC bay and Spare Parts Tray.
    this.partGeometries = {
      ram: createMergedGeometry(this.createRamGeometry(), tracker, 'geo_part_ram'),
      gpu: createMergedGeometry(this.createGpuGeometry(), tracker, 'geo_part_gpu'),
      ssd: createMergedGeometry(this.createSsdGeometry(), tracker, 'geo_part_ssd'),
      psu: createMergedGeometry(this.createPsuGeometry(), tracker, 'geo_part_psu'),
    };

    // 1. Static ATX tower chassis, monitor housing & 2x3 spare tray base batched
    // (tray base & walls are NEVER added to focusTargets so they cannot block spare raycasts!)
    const towerCenterZ = -0.09;
    const matteBatch = new ColorGeometryBatch();
    matteBatch.addBox({
      size: [0.32, 0.27, 0.012],
      pos: [0.04, 0.19, towerCenterZ - 0.06],
      color: '#1b3b34',
    });
    matteBatch.addBox({
      size: [0.08, 0.08, 0.042],
      pos: [0.01, 0.23, towerCenterZ - 0.032],
      color: '#334155',
    });
    matteBatch.addBox({
      size: [0.026, 0.09, 0.022],
      pos: [-0.055, 0.23, towerCenterZ - 0.045],
      color: '#475569',
    });
    // Compact diagnostic monitor stand & bezel
    matteBatch.addBox({
      size: [0.22, 0.15, 0.018],
      pos: [-0.34, 0.145, -0.17],
      rot: [0, 0.34, 0],
      color: '#1e293b',
    });
    matteBatch.addBox({
      size: [0.1, 0.012, 0.09],
      pos: [-0.34, 0.01, -0.17],
      rot: [0, 0.34, 0],
      color: '#334155',
    });
    matteBatch.addBox({
      size: [0.022, 0.09, 0.02],
      pos: [-0.35, 0.055, -0.18],
      rot: [0, 0.34, 0],
      color: '#334155',
    });
    // Spacious 2x3 Spare Parts Tray strictly inside workbench right margin (X: 0.250..0.480, Z: -0.170..0.230)
    matteBatch.addBox({
      size: [0.23, 0.014, 0.4],
      pos: [TRAY_CENTER_X, 0.007, TRAY_CENTER_Z],
      color: '#2c3e50',
    });
    matteBatch.addBox({
      size: [0.01, 0.022, 0.4],
      pos: [TRAY_CENTER_X - 0.11, 0.018, TRAY_CENTER_Z],
      color: '#475569',
    });
    matteBatch.addBox({
      size: [0.01, 0.022, 0.4],
      pos: [TRAY_CENTER_X + 0.11, 0.018, TRAY_CENTER_Z],
      color: '#475569',
    });
    matteBatch.addBox({
      size: [0.23, 0.022, 0.01],
      pos: [TRAY_CENTER_X, 0.018, TRAY_CENTER_Z - 0.195],
      color: '#475569',
    });
    matteBatch.addBox({
      size: [0.23, 0.022, 0.01],
      pos: [TRAY_CENTER_X, 0.018, TRAY_CENTER_Z + 0.195],
      color: '#475569',
    });

    const chassisMatteMesh = matteBatch.buildMesh(
      'pc_chassis_static_matte',
      baseMatteMat,
      tracker,
      true,
      true,
    );
    if (chassisMatteMesh) {
      this.group.add(chassisMatteMesh);
      this.exploreRaycastMeshes.push(chassisMatteMesh);
    }

    const metalBatch = new ColorGeometryBatch();
    metalBatch.addBox({
      size: [0.46, 0.016, 0.16],
      pos: [0, 0.014, towerCenterZ],
      color: '#27303d',
    });
    metalBatch.addBox({
      size: [0.46, 0.016, 0.16],
      pos: [0, 0.338, towerCenterZ],
      color: '#27303d',
    });
    metalBatch.addBox({
      size: [0.46, 0.34, 0.014],
      pos: [0, 0.176, towerCenterZ - 0.075],
      color: '#1f2937',
    });
    metalBatch.addBox({
      size: [0.016, 0.34, 0.16],
      pos: [-0.222, 0.176, towerCenterZ],
      color: '#2f3a4a',
    });
    metalBatch.addBox({
      size: [0.016, 0.34, 0.16],
      pos: [0.222, 0.176, towerCenterZ],
      color: '#2f3a4a',
    });
    metalBatch.addBox({
      size: [0.18, 0.01, 0.14],
      pos: [-0.12, 0.118, towerCenterZ],
      color: '#334155',
    });
    // Left vertical hinge knuckles on front-left edge of case
    metalBatch.addBox({
      size: [0.018, 0.036, 0.018],
      pos: [-0.228, 0.075, -0.004],
      color: '#94a3b8',
    });
    metalBatch.addBox({
      size: [0.018, 0.036, 0.018],
      pos: [-0.228, 0.275, -0.004],
      color: '#94a3b8',
    });
    // Case rubber feet
    metalBatch.addBox({
      size: [0.04, 0.01, 0.04],
      pos: [-0.19, 0.005, towerCenterZ - 0.05],
      color: '#111827',
    });
    metalBatch.addBox({
      size: [0.04, 0.01, 0.04],
      pos: [0.19, 0.005, towerCenterZ - 0.05],
      color: '#111827',
    });
    metalBatch.addBox({
      size: [0.04, 0.01, 0.04],
      pos: [-0.19, 0.005, towerCenterZ + 0.05],
      color: '#111827',
    });
    metalBatch.addBox({
      size: [0.04, 0.01, 0.04],
      pos: [0.19, 0.005, towerCenterZ + 0.05],
      color: '#111827',
    });

    const chassisMetalMesh = metalBatch.buildMesh(
      'pc_chassis_static_metal',
      baseMetalMat,
      tracker,
      true,
      true,
    );
    if (chassisMetalMesh) {
      this.group.add(chassisMetalMesh);
      this.exploreRaycastMeshes.push(chassisMetalMesh);
    }

    // 2. Single reused CanvasTexture for the diagnostic monitor (256x128)
    this.monitorCanvas = document.createElement('canvas');
    this.monitorCanvas.width = 256;
    this.monitorCanvas.height = 128;
    this.monitorCtx = this.monitorCanvas.getContext('2d');
    this.monitorTexture = tracker.track(new CanvasTexture(this.monitorCanvas));
    this.monitorTexture.colorSpace = SRGBColorSpace;
    this.drawMonitorScreen('idle');

    const diagScreenGeo = tracker.track(new BoxGeometry(0.195, 0.12, 0.006));
    const diagScreenMat = tracker.track(
      new MeshBasicMaterial({
        map: this.monitorTexture,
      }),
    );
    const diagScreen = new Mesh(diagScreenGeo, diagScreenMat);
    diagScreen.name = 'pc_test_monitor_screen';
    diagScreen.position.set(-0.336, 0.145, -0.158);
    diagScreen.rotation.y = 0.34;
    this.group.add(diagScreen);

    // 3. Prominent 3D power button on front-top edge of ATX tower
    const pwrGeo = tracker.track(new CylinderGeometry(0.022, 0.025, 0.016, 14));
    this.powerButtonMat = tracker.track(
      new MeshStandardMaterial({
        color: POWER_IDLE_COLOR,
        emissive: POWER_IDLE_COLOR,
        emissiveIntensity: 0.2,
        roughness: 0.3,
        metalness: 0.4,
      }),
    );
    this.powerButtonMesh = new Mesh(pwrGeo, this.powerButtonMat);
    this.powerButtonMesh.name = 'pc_power_button';
    this.powerButtonMesh.position.set(0.145, 0.352, towerCenterZ + 0.05);
    this.group.add(this.powerButtonMesh);

    // 4. Left-hinged side door pivot (bottom edge = 0.172 - 0.163 = 0.009 -> 3mm above ESD mat, 9mm above desk)
    this.sideCoverPivot.name = 'pc_side_cover_pivot';
    this.sideCoverPivot.position.set(-0.225, 0.172, -0.001);
    this.group.add(this.sideCoverPivot);

    const coverBatch = new ColorGeometryBatch();
    coverBatch.addBox({
      size: [0.45, 0.326, 0.014],
      pos: [0.225, 0, 0],
      color: '#3b4758',
    });
    coverBatch.addBox({
      size: [0.018, 0.14, 0.022],
      pos: [0.41, 0, 0.008],
      color: '#64748b',
    });
    const coverMat = tracker.track(baseMetalMat.clone());
    const coverMesh = coverBatch.buildMesh(
      'pc_side_cover',
      coverMat,
      tracker,
      true,
      true,
    );
    if (!coverMesh) {
      throw new Error('Failed to build PC side cover mesh');
    }
    this.sideCoverMesh = coverMesh;
    this.sideCoverPivot.add(this.sideCoverMesh);
    this.exploreRaycastMeshes.push(this.sideCoverMesh);

    const coverHitGeo = tracker.track(new BoxGeometry(0.47, 0.34, 0.036));
    this.sideCoverHitbox = new Mesh(coverHitGeo, this.coverHitboxMat);
    this.sideCoverHitbox.name = 'pc_side_cover_hitbox';
    this.sideCoverHitbox.position.set(0.225, 0, 0.004);
    this.sideCoverPivot.add(this.sideCoverHitbox);

    // 5. Five reusable Spare Parts Tray slots (2x3 spacious grid, non-overlapping hitboxes anchored in tray!)
    const spareHitGeo = tracker.track(new BoxGeometry(0.094, 0.048, 0.088));
    for (let i = 0; i < SPARE_GRID_COORDS.length; i += 1) {
      const coord = SPARE_GRID_COORDS[i];
      if (!coord) {
        continue;
      }
      const [sx, sz] = coord;
      const mat = tracker.track(baseMetalMat.clone());
      const mesh = new Mesh(this.partGeometries.ram, mat);
      mesh.name = `spare_part_${String(i)}`;
      mesh.scale.setScalar(0.56);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(sx, 0.03, sz);
      this.group.add(mesh);

      const hitboxMesh = new Mesh(spareHitGeo, this.spareHitboxMat);
      hitboxMesh.name = `spare_hitbox_${String(i)}`;
      hitboxMesh.position.set(sx, 0.038, sz);
      this.group.add(hitboxMesh);

      this.objectToSpareIndex.set(hitboxMesh, i);

      this.spareSlots.push({
        index: i,
        mesh,
        hitboxMesh,
        material: mat,
        basePos: new Vector3(sx, 0.03, sz),
        liftedPos: new Vector3(sx, 0.068, sz),
        baseColor: new Color('#ffffff'),
        decoyColor: new Color('#d6b87c'),
        goodColor: new Color('#bbf7d0'),
        spareId: '',
        partId: 'ram',
        isWrongSpecDecoy: false,
        shakeTimer: 0,
        snapPulseTimer: 0,
      });
    }

    // 6. Four reusable internal PC parts (removed faulty parking zone is safely OUTSIDE door swing arc!)
    this.registerPart(
      tracker,
      baseMetalMat,
      'ram',
      new Vector3(0.115, 0.225, towerCenterZ - 0.02),
      new Vector3(-0.44, 0.022, 0.06),
      new Vector3(0, 0.055, 0.024),
      0,
      -Math.PI / 2,
    );
    this.registerPart(
      tracker,
      baseMetalMat,
      'gpu',
      new Vector3(-0.025, 0.148, towerCenterZ + 0.005),
      new Vector3(-0.47, 0.028, 0.11),
      new Vector3(0.065, 0.02, 0.044),
      0,
      0,
    );
    this.registerPart(
      tracker,
      baseMetalMat,
      'ssd',
      new Vector3(0.135, 0.068, towerCenterZ - 0.005),
      new Vector3(-0.43, 0.016, 0.06),
      new Vector3(0, 0.026, 0.022),
      0,
      -Math.PI / 2,
    );
    this.registerPart(
      tracker,
      baseMetalMat,
      'psu',
      new Vector3(-0.12, 0.068, towerCenterZ + 0.005),
      new Vector3(-0.45, 0.052, 0.12),
      new Vector3(0.045, 0.032, 0.06),
      0,
      0,
    );

    // 7. Single ghost install target box shown at empty faulty bay when spare is selected in part_removed ONLY
    const guideGeo = tracker.track(new BoxGeometry(0.14, 0.09, 0.09));
    this.installGuideMat = tracker.track(
      new MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    );
    this.installGuideMesh = new Mesh(guideGeo, this.installGuideMat);
    this.installGuideMesh.name = 'pc_install_slot_guide';
    this.installGuideMesh.visible = false;
    this.group.add(this.installGuideMesh);

    // 8. Single shared pulsing red fault LED
    const ledGeo = tracker.track(new SphereGeometry(0.011, 8, 6));
    this.faultLedMat = tracker.track(
      new MeshStandardMaterial({
        color: FAULT_LED_BASE_COLOR,
        emissive: FAULT_LED_BASE_COLOR,
        emissiveIntensity: 1.5,
        roughness: 0.2,
        metalness: 0.0,
      }),
    );
    this.faultLedMesh = new Mesh(ledGeo, this.faultLedMat);
    this.faultLedMesh.name = 'pc_fault_led';
    this.faultLedMesh.visible = false;
    this.group.add(this.faultLedMesh);

    this.syncFromState(this.stateStore.getState(), true);

    this.unsubs.push(
      this.stateStore.subscribe((next) => {
        this.syncFromState(next, false);
      }),
      this.eventBus.on('repair:failedAttempt', ({ reason, part }) => {
        if (reason === 'healthy_part') {
          const entry = this.parts.get(part);
          if (entry) {
            entry.shakeTimer = SHAKE_DURATION;
          }
        } else if (
          reason === 'wrong_part' ||
          reason === 'wrong_spec' ||
          reason === 'out_of_order'
        ) {
          const selIdx = this.activeJob?.selectedSpareIndex;
          if (selIdx !== null && selIdx !== undefined) {
            const slot = this.spareSlots[selIdx];
            if (slot) {
              slot.shakeTimer = SHAKE_DURATION;
            }
          }
        }
      }),
      this.eventBus.on('repair:partInstalled', () => {
        const installedId = this.activeJob?.installedSpareId;
        if (!installedId) {
          return;
        }
        for (const slot of this.spareSlots) {
          if (slot.spareId === installedId) {
            slot.snapPulseTimer = SNAP_PULSE_DURATION;
            break;
          }
        }
      }),
      this.eventBus.on('repair:toggleHitboxes', () => {
        if (!isDebugModeEnabled()) {
          return;
        }
        this.hitboxesDebugVisible = !this.hitboxesDebugVisible;
        this.spareHitboxMat.visible = this.hitboxesDebugVisible;
        this.coverHitboxMat.visible = this.hitboxesDebugVisible;
      }),
      this.eventBus.on('repair:reset', () => {
        this.resetRigFromState();
      }),
    );
  }

  private resetRigFromState(): void {
    for (const entry of this.parts.values()) {
      entry.shakeTimer = 0;
    }
    for (const slot of this.spareSlots) {
      slot.shakeTimer = 0;
      slot.snapPulseTimer = 0;
    }
    this.syncFromState(this.stateStore.getState(), true);
    if (isDebugModeEnabled()) {
      this.eventBus.emit('repair:debugHit', { target: 'reset' });
    }
  }

  /**
   * Builds `activeRaycastTargets` strictly from `job.phase` (Single Source of Truth).
   * Never includes hidden/disabled meshes (Three.js Raycaster still intersects `visible = false`).
   */
  private rebuildRaycastTargets(job: RepairJobState | null): void {
    this.activeRaycastTargets.length = 0;
    if (!job || !this.group.visible) {
      return;
    }

    const elig = getRepairPhaseEligibility(job);

    if (elig.spares) {
      for (const slot of this.spareSlots) {
        const option = job.spareOptions[slot.index];
        const installedHere =
          option !== undefined &&
          job.installedSpareId !== null &&
          option.spareId === job.installedSpareId;
        if (option !== undefined && !installedHere) {
          this.activeRaycastTargets.push(slot.hitboxMesh);
        }
      }
    }

    if (elig.installGuide) {
      this.activeRaycastTargets.push(this.installGuideMesh);
    }

    if (elig.internalParts) {
      for (const entry of this.parts.values()) {
        this.activeRaycastTargets.push(entry.mesh);
      }
    }

    if (elig.powerButton) {
      this.activeRaycastTargets.push(this.powerButtonMesh);
    }

    if (elig.cover) {
      this.activeRaycastTargets.push(this.sideCoverHitbox);
    }
  }

  /**
   * Debug-only raycast self-check run when workbench Focus settles (?debug=1).
   * Fires a ray from camera directly to every active un-installed spare hitbox center.
   */
  public runHitboxSelfCheck(): void {
    if (!isDebugModeEnabled() || !this.group.visible || !this.activeJob) {
      return;
    }

    const elig = getRepairPhaseEligibility(this.activeJob);
    if (!elig.spares) {
      return;
    }

    this.group.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);

    const blocked: number[] = [];
    for (const slot of this.spareSlots) {
      const installedHere =
        this.activeJob.installedSpareId !== null &&
        slot.spareId === this.activeJob.installedSpareId;
      if (!slot.mesh.visible || installedHere) {
        continue;
      }

      slot.hitboxMesh.getWorldPosition(this.tempVec);
      this.tempVec.project(this.camera);
      this.ndc.set(this.tempVec.x, this.tempVec.y);
      this.raycaster.setFromCamera(this.ndc, this.camera);

      this.hits.length = 0;
      this.raycaster.intersectObjects(this.activeRaycastTargets, false, this.hits);
      const firstHit = this.hits[0];
      if (firstHit?.object !== slot.hitboxMesh) {
        blocked.push(slot.index);
        console.warn(
          `[HitboxSelfCheck] Spare slot ${String(slot.index)} occluded by:`,
          firstHit?.object.name ?? 'none',
        );
      }
    }

    if (blocked.length > 0) {
      this.eventBus.emit('hud:toast', {
        message: `تحذير: قطع محجوبة في الصندوق (${blocked.join(', ')})`,
      });
    }
  }

  private drawMonitorScreen(mode: 'idle' | 'ok'): void {
    if (this.lastMonitorBootState === mode || !this.monitorCtx) {
      return;
    }
    this.lastMonitorBootState = mode;
    const ctx = this.monitorCtx;
    const w = this.monitorCanvas.width;
    const h = this.monitorCanvas.height;

    if (mode === 'idle') {
      ctx.fillStyle = '#090f1a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 4;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 18px monospace';
      ctx.fillText('NO SIGNAL', 78, 70);
    } else {
      ctx.fillStyle = '#062016';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 4;
      ctx.strokeRect(6, 6, w - 12, h - 12);
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('BIOS OK', 22, 42);
      ctx.fillStyle = '#bbf7d0';
      ctx.font = '15px monospace';
      ctx.fillText('[OK] POST PASSED', 22, 74);
      ctx.fillText('[OK] BOOT SUCCESS', 22, 100);
    }

    this.monitorTexture.needsUpdate = true;
  }

  private createRamGeometry(): ColorGeometryBatch {
    const batch = new ColorGeometryBatch();
    batch.addBox({ size: [0.024, 0.12, 0.032], pos: [-0.022, 0, 0], color: '#10b981' });
    batch.addBox({ size: [0.024, 0.12, 0.032], pos: [0.022, 0, 0], color: '#059669' });
    batch.addBox({ size: [0.072, 0.014, 0.028], pos: [0, 0.062, 0], color: '#334155' });
    return batch;
  }

  private createGpuGeometry(): ColorGeometryBatch {
    const batch = new ColorGeometryBatch();
    batch.addBox({ size: [0.22, 0.044, 0.072], pos: [0, 0, 0], color: '#475569' });
    const fanGeo = new CylinderGeometry(0.024, 0.024, 0.008, 10);
    batch.addGeometry(fanGeo, '#1e293b', [-0.055, 0, 0.038], [Math.PI / 2, 0, 0]);
    batch.addGeometry(fanGeo, '#1e293b', [0.045, 0, 0.038], [Math.PI / 2, 0, 0]);
    fanGeo.dispose();
    batch.addBox({ size: [0.21, 0.008, 0.01], pos: [0, 0.024, 0.03], color: '#38bdf8' });
    return batch;
  }

  private createSsdGeometry(): ColorGeometryBatch {
    const batch = new ColorGeometryBatch();
    batch.addBox({ size: [0.095, 0.066, 0.02], pos: [0, 0, 0], color: '#2563eb' });
    batch.addBox({
      size: [0.06, 0.026, 0.022],
      pos: [0, 0.005, 0.001],
      color: '#e2e8f0',
    });
    return batch;
  }

  private createPsuGeometry(): ColorGeometryBatch {
    const batch = new ColorGeometryBatch();
    batch.addBox({ size: [0.145, 0.092, 0.105], pos: [0, 0, 0], color: '#1f2937' });
    batch.addBox({
      size: [0.075, 0.05, 0.008],
      pos: [-0.015, 0, 0.054],
      color: '#f59e0b',
    });
    return batch;
  }

  private registerPart(
    tracker: ResourceTracker,
    baseMat: MeshStandardMaterial,
    id: RepairPartId,
    homePos: Vector3,
    removedPos: Vector3,
    ledOffset: Vector3,
    baseRotX: number,
    removedRotX: number,
  ): void {
    const mat = tracker.track(baseMat.clone());
    const mesh = new Mesh(this.partGeometries[id], mat);
    mesh.name = `pc_part_${id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    mesh.position.copy(homePos);
    mesh.rotation.x = baseRotX;
    this.group.add(mesh);
    this.objectToPart.set(mesh, id);

    this.parts.set(id, {
      id,
      mesh,
      material: mat,
      baseEmissive: mat.emissive.clone(),
      baseIntensity: mat.emissiveIntensity,
      homePos,
      removedPos,
      ledOffset,
      baseRotX,
      removedRotX,
      shakeTimer: 0,
    });
  }

  private syncSpareTrayFromJob(job: RepairJobState): void {
    for (let i = 0; i < this.spareSlots.length; i += 1) {
      const slot = this.spareSlots[i];
      const option = job.spareOptions[i];
      if (!slot) {
        continue;
      }
      if (!option) {
        slot.mesh.visible = false;
        slot.hitboxMesh.visible = false;
        slot.spareId = '';
        continue;
      }

      slot.mesh.visible = true;
      slot.hitboxMesh.visible = true;
      slot.spareId = option.spareId;
      slot.partId = option.part;
      slot.isWrongSpecDecoy = option.isWrongSpecDecoy;
      slot.shakeTimer = 0;
      slot.snapPulseTimer = 0;
      slot.mesh.geometry = this.partGeometries[option.part];
      slot.mesh.scale.setScalar(getTrayScaleForPart(option.part));
      slot.mesh.position.copy(slot.basePos);
      slot.mesh.rotation.x = -Math.PI / 2;
      slot.hitboxMesh.position.set(slot.basePos.x, 0.038, slot.basePos.z);
      slot.material.color.copy(
        option.isWrongSpecDecoy ? slot.decoyColor : slot.baseColor,
      );
    }
  }

  private isFaultyRemovedForPhase(phase: RepairPhase): boolean {
    return (
      phase === 'part_removed' ||
      phase === 'part_installed' ||
      phase === 'cover_closed_after' ||
      phase === 'boot_success' ||
      phase === 'paid'
    );
  }

  private syncFromState(
    state: ReturnType<StateStore['getState']>,
    snapImmediately: boolean,
  ): void {
    const unlocked = state.story.nebenjobUnlocked;
    const job = state.activeRepair;
    this.activeJob = job;
    this.group.visible = unlocked && job !== null;

    if (!job) {
      this.lastJobId = null;
      this.faultLedMesh.visible = false;
      this.installGuideMesh.visible = false;
      this.rebuildRaycastTargets(null);
      return;
    }

    const jobChanged = this.lastJobId !== job.jobId;
    if (jobChanged) {
      this.lastJobId = job.jobId;
      this.syncSpareTrayFromJob(job);
      this.drawMonitorScreen('idle');
    }

    this.lastPhase = job.phase;
    const isCoverOpen =
      job.phase === 'cover_open' ||
      job.phase === 'part_removed' ||
      job.phase === 'part_installed';
    const isFaultyRemoved = this.isFaultyRemovedForPhase(job.phase);
    const isBooted = job.phase === 'boot_success' || job.phase === 'paid';
    const elig = getRepairPhaseEligibility(job);

    this.drawMonitorScreen(isBooted ? 'ok' : 'idle');

    if (snapImmediately || jobChanged) {
      this.doorProgress = isCoverOpen ? 1 : 0;
      this.sideCoverPivot.rotation.y = this.doorProgress * DOOR_OPEN_ANGLE_RAD;

      for (const entry of this.parts.values()) {
        const atRemovedSpot = isFaultyRemoved && entry.id === job.faultyPart;
        entry.mesh.position.copy(atRemovedSpot ? entry.removedPos : entry.homePos);
        entry.mesh.rotation.x = atRemovedSpot ? entry.removedRotX : entry.baseRotX;
        entry.mesh.scale.setScalar(1);
        entry.material.color.copy(atRemovedSpot ? REMOVED_DEAD_TINT : HEALTHY_TINT_COLOR);
      }

      const faultyEntry = this.parts.get(job.faultyPart);
      for (const slot of this.spareSlots) {
        const installedHere =
          job.installedSpareId !== null && slot.spareId === job.installedSpareId;
        if (installedHere && faultyEntry) {
          slot.mesh.position.copy(faultyEntry.homePos);
          slot.mesh.rotation.x = faultyEntry.baseRotX;
          slot.mesh.scale.setScalar(1);
          slot.hitboxMesh.visible = false;
        } else {
          slot.mesh.position.copy(slot.basePos);
          slot.mesh.rotation.x = -Math.PI / 2;
          slot.mesh.scale.setScalar(getTrayScaleForPart(slot.partId));
          slot.hitboxMesh.position.set(slot.basePos.x, 0.038, slot.basePos.z);
          slot.hitboxMesh.visible = slot.mesh.visible;
        }
      }
    }

    for (const entry of this.parts.values()) {
      const removedDead = isFaultyRemoved && entry.id === job.faultyPart;
      entry.material.color.copy(removedDead ? REMOVED_DEAD_TINT : HEALTHY_TINT_COLOR);

      if (isCoverOpen && !removedDead && job.inspectedPart === entry.id) {
        entry.material.emissive.copy(INSPECT_HIGHLIGHT_COLOR);
        entry.material.emissiveIntensity = INSPECT_HIGHLIGHT_INTENSITY;
      } else {
        entry.material.emissive.copy(entry.baseEmissive);
        entry.material.emissiveIntensity = entry.baseIntensity;
      }
    }

    for (const slot of this.spareSlots) {
      const option = job.spareOptions[slot.index];
      const installedHere =
        option !== undefined &&
        job.installedSpareId !== null &&
        option.spareId === job.installedSpareId;
      slot.mesh.visible = Boolean(option);
      slot.hitboxMesh.visible = Boolean(option) && !installedHere;

      if (installedHere) {
        slot.material.color.copy(slot.goodColor);
        slot.material.emissive.set('#000000');
        slot.material.emissiveIntensity = 0;
      } else if (job.selectedSpareIndex === slot.index) {
        slot.material.color.copy(
          slot.isWrongSpecDecoy ? slot.decoyColor : slot.baseColor,
        );
        slot.material.emissive.copy(SPARE_SELECTED_COLOR);
        slot.material.emissiveIntensity = 0.35;
      } else {
        slot.material.color.copy(
          slot.isWrongSpecDecoy ? slot.decoyColor : slot.baseColor,
        );
        slot.material.emissive.set('#000000');
        slot.material.emissiveIntensity = 0;
      }
    }

    this.installGuideMesh.visible = elig.installGuide;
    if (elig.installGuide) {
      const faultyEntry = this.parts.get(job.faultyPart);
      if (faultyEntry) {
        this.installGuideMesh.position.copy(faultyEntry.homePos);
      }
    }

    this.rebuildRaycastTargets(job);
  }

  public update(dtSeconds: number, inFocus: boolean, inputManager: InputManager): void {
    this.animTime += dtSeconds;

    if (!this.group.visible) {
      return;
    }

    if (inFocus) {
      inputManager.tickFocusHold(dtSeconds);
      if (inputManager.consumeFocusGesture(this.gesture)) {
        this.handleFocusGesture(this.gesture);
      }
    }

    const job = this.activeJob;
    if (!job) {
      return;
    }

    const alpha = 1 - Math.exp(-ANIM_SPEED * dtSeconds);
    const isCoverOpen =
      this.lastPhase === 'cover_open' ||
      this.lastPhase === 'part_removed' ||
      this.lastPhase === 'part_installed';
    const isFaultyRemoved = this.isFaultyRemovedForPhase(this.lastPhase);

    // Smooth left-hinged door swing (exact reverse on close)
    const targetDoorProgress = isCoverOpen ? 1 : 0;
    if (Math.abs(this.doorProgress - targetDoorProgress) > 0.001) {
      const step = DOOR_SWING_SPEED * dtSeconds;
      if (this.doorProgress < targetDoorProgress) {
        this.doorProgress = Math.min(targetDoorProgress, this.doorProgress + step);
      } else {
        this.doorProgress = Math.max(targetDoorProgress, this.doorProgress - step);
      }
      this.sideCoverPivot.rotation.y = this.doorProgress * DOOR_OPEN_ANGLE_RAD;
    }

    // Original internal PC parts (removed faulty part stays permanently outside door arc on desk)
    for (const entry of this.parts.values()) {
      const atRemoved = isFaultyRemoved && entry.id === job.faultyPart;
      const targetPos = atRemoved ? entry.removedPos : entry.homePos;
      const targetRotX = atRemoved ? entry.removedRotX : entry.baseRotX;

      this.tempVec.copy(targetPos);
      if (entry.shakeTimer > 0) {
        entry.shakeTimer = Math.max(0, entry.shakeTimer - dtSeconds);
        this.tempVec.x += Math.sin(entry.shakeTimer * 52) * 0.012;
      }
      entry.mesh.position.lerp(this.tempVec, alpha);
      entry.mesh.rotation.x += (targetRotX - entry.mesh.rotation.x) * alpha;
      entry.mesh.scale.setScalar(1);
    }

    // Spare parts: selected lifts, wrong shakes back, installed spare ITSELF snaps into faulty bay
    const faultyEntry = this.parts.get(job.faultyPart);
    for (const slot of this.spareSlots) {
      if (!slot.mesh.visible) {
        continue;
      }
      const installedHere =
        job.installedSpareId !== null && slot.spareId === job.installedSpareId;
      const isSelected = !installedHere && job.selectedSpareIndex === slot.index;

      if (installedHere && faultyEntry) {
        slot.mesh.position.lerp(faultyEntry.homePos, alpha);
        slot.mesh.rotation.x += (faultyEntry.baseRotX - slot.mesh.rotation.x) * alpha;

        if (slot.snapPulseTimer > 0) {
          slot.snapPulseTimer = Math.max(0, slot.snapPulseTimer - dtSeconds);
          const pulse =
            1 + Math.sin((slot.snapPulseTimer / SNAP_PULSE_DURATION) * Math.PI) * 0.14;
          slot.mesh.scale.setScalar(pulse);
        } else {
          const nextScale = slot.mesh.scale.x + (1 - slot.mesh.scale.x) * alpha;
          slot.mesh.scale.setScalar(nextScale);
        }
        continue;
      }

      const trayScale = getTrayScaleForPart(slot.partId);
      this.tempVec.copy(isSelected ? slot.liftedPos : slot.basePos);
      if (slot.shakeTimer > 0) {
        slot.shakeTimer = Math.max(0, slot.shakeTimer - dtSeconds);
        this.tempVec.x += Math.sin(slot.shakeTimer * 54) * 0.014;
      }
      slot.mesh.position.lerp(this.tempVec, alpha);
      slot.mesh.rotation.x += (-Math.PI / 2 - slot.mesh.rotation.x) * alpha;
      const nextScale = slot.mesh.scale.x + (trayScale - slot.mesh.scale.x) * alpha;
      slot.mesh.scale.setScalar(nextScale);
    }

    if (this.lastPhase === 'cover_open' && faultyEntry) {
      this.faultLedMesh.visible = true;
      this.faultLedMesh.position
        .copy(faultyEntry.mesh.position)
        .add(faultyEntry.ledOffset);
      this.faultLedMat.emissiveIntensity = 0.85 + Math.sin(this.animTime * 6.5) * 0.65;
    } else {
      this.faultLedMesh.visible = false;
    }

    if (this.installGuideMesh.visible) {
      this.installGuideMat.opacity = 0.24 + Math.sin(this.animTime * 6.0) * 0.14;
    }

    if (this.lastPhase === 'cover_closed_after') {
      this.powerButtonMat.color.copy(POWER_READY_COLOR);
      this.powerButtonMat.emissive.copy(POWER_READY_COLOR);
      this.powerButtonMat.emissiveIntensity = 0.8 + Math.sin(this.animTime * 6.0) * 0.5;
    } else if (this.lastPhase === 'boot_success' || this.lastPhase === 'paid') {
      this.powerButtonMat.color.copy(POWER_ON_COLOR);
      this.powerButtonMat.emissive.copy(POWER_ON_COLOR);
      this.powerButtonMat.emissiveIntensity = 1.25;
    } else {
      this.powerButtonMat.color.copy(POWER_IDLE_COLOR);
      this.powerButtonMat.emissive.copy(POWER_IDLE_COLOR);
      this.powerButtonMat.emissiveIntensity = 0.15;
    }
  }

  private handleFocusGesture(gesture: FocusGesture): void {
    const job = this.activeJob;
    if (!job) {
      return;
    }

    const elig = getRepairPhaseEligibility(job);
    this.ndc.set(gesture.ndcX, gesture.ndcY);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndc, this.camera);

    this.hits.length = 0;
    this.raycaster.intersectObjects(this.activeRaycastTargets, false, this.hits);

    const firstHit = this.hits[0];
    if (isDebugModeEnabled()) {
      this.eventBus.emit('repair:debugHit', {
        target: firstHit?.object.name ?? 'none',
      });
    }
    if (!firstHit) {
      return;
    }

    const spareIndex = this.objectToSpareIndex.get(firstHit.object);
    if (spareIndex !== undefined && elig.spares) {
      this.eventBus.emit('repair:selectSpare', { spareIndex });
      return;
    }

    if (firstHit.object === this.powerButtonMesh && elig.powerButton) {
      this.eventBus.emit('repair:powerOn');
      return;
    }

    if (firstHit.object === this.sideCoverHitbox && elig.cover) {
      this.eventBus.emit('repair:toggleCover');
      return;
    }

    if (
      firstHit.object === this.installGuideMesh &&
      elig.installGuide &&
      job.phase === 'part_removed'
    ) {
      this.eventBus.emit('repair:installPart', { part: job.faultyPart });
      return;
    }

    const partId = this.objectToPart.get(firstHit.object);
    if (!partId || !elig.internalParts) {
      return;
    }

    // Touching/pulling a PC part in cover_open is ALWAYS inspect or remove — never install.
    if (gesture.kind === 'pull') {
      if (job.phase === 'cover_open') {
        this.eventBus.emit('repair:removePart', { part: partId });
      } else {
        this.eventBus.emit('repair:inspectPart', { part: partId });
      }
      return;
    }

    if (gesture.kind === 'tap') {
      this.eventBus.emit('repair:inspectPart', { part: partId });
    }
  }

  public dispose(): void {
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.objectToPart.clear();
    this.objectToSpareIndex.clear();
    this.parts.clear();
    this.spareSlots.length = 0;
    this.activeRaycastTargets.length = 0;
    this.exploreRaycastMeshes.length = 0;
    this.hits.length = 0;
  }
}
