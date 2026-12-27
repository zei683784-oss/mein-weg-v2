import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Raycaster,
  SphereGeometry,
  Vector2,
  Vector3,
  type Intersection,
  type Object3D,
  type PerspectiveCamera,
} from 'three';
import type { EventBus } from '../core/EventBus';
import type { FocusGesture, InputManager } from '../core/InputManager';
import type { ResourceTracker } from '../core/ResourceTracker';
import type { RepairJobState, StateStore } from '../core/StateStore';
import type { RepairPartId } from '../data/repairCatalog';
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

const INSPECT_HIGHLIGHT_COLOR = new Color('#38bdf8');
const INSPECT_HIGHLIGHT_INTENSITY = 0.28;
const FAULT_LED_BASE_COLOR = new Color('#ef4444');
const ANIM_SPEED = 7.2;
const SHAKE_DURATION = 0.36;

/**
 * Reusable 3D PC tower, removable side cover, 4 interactive components (RAM, GPU, SSD, PSU),
 * single shared pulsing fault LED, and compact diagnostic monitor (ready for Step 1.4b boot test).
 * Reads Focus gestures strictly from InputManager — zero direct DOM pointer listeners.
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

  private readonly focusTargets: Object3D[] = [];
  private readonly objectToPart = new Map<Object3D, RepairPartId>();
  private readonly parts = new Map<RepairPartId, PartEntry>();
  private readonly unsubs: (() => void)[] = [];

  private readonly sideCoverMesh: Mesh;
  private readonly coverClosedPos = new Vector3(0, 0.176, 0.002);
  private readonly coverOpenPos = new Vector3(-0.02, 0.24, -0.23);
  private readonly faultLedMesh: Mesh;
  private readonly faultLedMat: MeshStandardMaterial;

  private animTime = 0;
  private activeJob: RepairJobState | null = null;
  private coverOpen = false;
  private inspectedPart: RepairPartId | null = null;
  private removedPart: RepairPartId | null = null;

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
    this.raycaster.far = 2.6;

    // 1. Static ATX tower chassis & motherboard details batched (2 draw calls total)
    const towerCenterZ = -0.09;
    const matteBatch = new ColorGeometryBatch();
    // Motherboard dark PCB mounted on back interior wall
    matteBatch.addBox({
      size: [0.32, 0.27, 0.012],
      pos: [0.04, 0.19, towerCenterZ - 0.06],
      color: '#1b3b34',
    });
    // CPU cooler block + fan shroud (static context)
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
    // Diagnostic monitor stand & bezel (screen lights up in Step 1.4b)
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
    // Outer ATX case walls (open +Z side facing Focus Camera)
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
    // PSU shroud divider lip
    metalBatch.addBox({
      size: [0.18, 0.01, 0.14],
      pos: [-0.12, 0.118, towerCenterZ],
      color: '#334155',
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

    // Small dark diagnostic display glass (ready for Step 1.4b boot test output)
    const diagScreenGeo = tracker.track(new BoxGeometry(0.195, 0.12, 0.006));
    const diagScreenMat = tracker.track(
      new MeshBasicMaterial({
        color: '#0f172a',
      }),
    );
    const diagScreen = new Mesh(diagScreenGeo, diagScreenMat);
    diagScreen.name = 'pc_test_monitor_screen';
    diagScreen.position.set(-0.336, 0.145, -0.158);
    diagScreen.rotation.y = 0.34;
    this.group.add(diagScreen);

    // 2. Removable side cover (separate mesh with cloned material)
    const coverBatch = new ColorGeometryBatch();
    coverBatch.addBox({ size: [0.45, 0.326, 0.014], pos: [0, 0, 0], color: '#3b4758' });
    coverBatch.addBox({
      size: [0.018, 0.14, 0.022],
      pos: [0.185, 0, 0.008],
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
    this.sideCoverMesh.position.copy(this.coverClosedPos);
    this.group.add(this.sideCoverMesh);
    this.focusTargets.push(this.sideCoverMesh);
    this.exploreRaycastMeshes.push(this.sideCoverMesh);

    // 3. Four reusable interactive components inside the open bay
    this.registerPart(
      tracker,
      baseMetalMat,
      'ram',
      this.createRamGeometry(),
      new Vector3(0.115, 0.225, towerCenterZ - 0.02),
      new Vector3(-0.14, 0.022, 0.14),
      new Vector3(0, 0.055, 0.024),
      0,
      -Math.PI / 2,
    );

    this.registerPart(
      tracker,
      baseMetalMat,
      'gpu',
      this.createGpuGeometry(),
      new Vector3(-0.025, 0.148, towerCenterZ + 0.005),
      new Vector3(0.03, 0.034, 0.16),
      new Vector3(0.065, 0.02, 0.044),
      0,
      0,
    );

    this.registerPart(
      tracker,
      baseMetalMat,
      'ssd',
      this.createSsdGeometry(),
      new Vector3(0.135, 0.068, towerCenterZ - 0.005),
      new Vector3(0.17, 0.02, 0.15),
      new Vector3(0, 0.026, 0.022),
      0,
      -Math.PI / 2,
    );

    this.registerPart(
      tracker,
      baseMetalMat,
      'psu',
      this.createPsuGeometry(),
      new Vector3(-0.12, 0.068, towerCenterZ + 0.005),
      new Vector3(-0.05, 0.052, 0.15),
      new Vector3(0.045, 0.032, 0.06),
      0,
      0,
    );

    // 4. Single shared pulsing fault LED (1 draw call) attached dynamically near faulty part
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

    this.syncFromState(this.stateStore.getState().activeRepair, true);

    this.unsubs.push(
      this.stateStore.subscribe((next) => {
        this.syncFromState(next.activeRepair, false);
      }),
      this.eventBus.on('repair:failedAttempt', ({ reason, part }) => {
        if (reason === 'healthy_part') {
          const entry = this.parts.get(part);
          if (entry) {
            entry.shakeTimer = SHAKE_DURATION;
          }
        }
      }),
    );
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
    batch: ColorGeometryBatch,
    homePos: Vector3,
    removedPos: Vector3,
    ledOffset: Vector3,
    baseRotX: number,
    removedRotX: number,
  ): void {
    const mat = tracker.track(baseMat.clone());
    const mesh = batch.buildMesh(`pc_part_${id}`, mat, tracker, true, true);
    if (!mesh) {
      throw new Error(`Failed to build PC part mesh: ${id}`);
    }

    mesh.position.copy(homePos);
    mesh.rotation.x = baseRotX;
    this.group.add(mesh);
    this.focusTargets.push(mesh);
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

  private syncFromState(job: RepairJobState | null, snapImmediately: boolean): void {
    this.activeJob = job;
    this.coverOpen = job ? job.coverOpen : false;
    this.inspectedPart = job ? job.inspectedPart : null;
    this.removedPart = job ? job.removedPart : null;

    if (snapImmediately) {
      this.sideCoverMesh.position.copy(
        this.coverOpen ? this.coverOpenPos : this.coverClosedPos,
      );
      for (const entry of this.parts.values()) {
        const isRemoved = this.removedPart === entry.id;
        entry.mesh.position.copy(isRemoved ? entry.removedPos : entry.homePos);
        entry.mesh.rotation.x = isRemoved ? entry.removedRotX : entry.baseRotX;
      }
    }

    for (const entry of this.parts.values()) {
      if (this.inspectedPart === entry.id && this.coverOpen) {
        entry.material.emissive.copy(INSPECT_HIGHLIGHT_COLOR);
        entry.material.emissiveIntensity = INSPECT_HIGHLIGHT_INTENSITY;
      } else {
        entry.material.emissive.copy(entry.baseEmissive);
        entry.material.emissiveIntensity = entry.baseIntensity;
      }
    }
  }

  public update(dtSeconds: number, inFocus: boolean, inputManager: InputManager): void {
    this.animTime += dtSeconds;

    if (inFocus) {
      inputManager.tickFocusHold(dtSeconds);
      if (inputManager.consumeFocusGesture(this.gesture)) {
        this.handleFocusGesture(this.gesture);
      }
    }

    const alpha = 1 - Math.exp(-ANIM_SPEED * dtSeconds);

    // Smoothly slide side cover between closed bay and open parked slot
    const targetCover = this.coverOpen ? this.coverOpenPos : this.coverClosedPos;
    this.sideCoverMesh.position.lerp(targetCover, alpha);

    // Smoothly animate each reusable PC part (home <-> ESD mat) + failed-attempt shake
    for (const entry of this.parts.values()) {
      const isRemoved = this.removedPart === entry.id;
      const targetPos = isRemoved ? entry.removedPos : entry.homePos;
      const targetRotX = isRemoved ? entry.removedRotX : entry.baseRotX;

      this.tempVec.copy(targetPos);
      if (entry.shakeTimer > 0) {
        entry.shakeTimer = Math.max(0, entry.shakeTimer - dtSeconds);
        const wave = Math.sin(entry.shakeTimer * 52) * 0.012;
        this.tempVec.x += wave;
      }

      entry.mesh.position.lerp(this.tempVec, alpha);
      entry.mesh.rotation.x += (targetRotX - entry.mesh.rotation.x) * alpha;
    }

    // Subtle pulsing red fault LED attached near faulty part (turns off once unplugged onto ESD mat)
    if (
      this.activeJob &&
      this.coverOpen &&
      this.removedPart !== this.activeJob.faultyPart
    ) {
      const faultyEntry = this.parts.get(this.activeJob.faultyPart);
      if (faultyEntry) {
        this.faultLedMesh.visible = true;
        this.faultLedMesh.position
          .copy(faultyEntry.mesh.position)
          .add(faultyEntry.ledOffset);
        this.faultLedMat.emissiveIntensity = 0.85 + Math.sin(this.animTime * 6.5) * 0.65;
      } else {
        this.faultLedMesh.visible = false;
      }
    } else {
      this.faultLedMesh.visible = false;
    }
  }

  private handleFocusGesture(gesture: FocusGesture): void {
    this.ndc.set(gesture.ndcX, gesture.ndcY);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndc, this.camera);

    this.hits.length = 0;
    this.raycaster.intersectObjects(this.focusTargets, false, this.hits);

    const firstHit = this.hits[0];
    if (!firstHit) {
      return;
    }

    if (firstHit.object === this.sideCoverMesh) {
      this.eventBus.emit('repair:toggleCover');
      return;
    }

    const partId = this.objectToPart.get(firstHit.object);
    if (!partId) {
      return;
    }

    if (gesture.kind === 'pull') {
      this.eventBus.emit('repair:removePart', { part: partId });
    } else if (gesture.kind === 'tap') {
      this.eventBus.emit('repair:inspectPart', { part: partId });
    }
  }

  public dispose(): void {
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.objectToPart.clear();
    this.parts.clear();
    this.focusTargets.length = 0;
    this.exploreRaycastMeshes.length = 0;
    this.hits.length = 0;
  }
}
