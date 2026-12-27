import {
  BoxGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Scene,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import type { EventBus, FocusTarget } from '../core/EventBus';
import type { InputManager } from '../core/InputManager';
import type { DayPhase, StateStore } from '../core/StateStore';
import type { SceneId } from '../data/constants';
import { STEP_15_STRINGS } from '../data/strings';
import { InteractionSystem } from '../systems/InteractionSystem';
import { PlayerController } from '../systems/PlayerController';
import { BaseScene } from './BaseScene';
import { ColorGeometryBatch } from './geometryBatch';
import { PcWorkbenchRig } from './PcWorkbenchRig';
import { WG_ROOM as ROOM, WG_WINDOW_OPENING as WINDOW_OPENING } from './wgRoomLayout';
import {
  createClockTexture,
  createEsdMatTexture,
  createLaptopScreenTexture,
  createParquetTexture,
  createPosterTexture,
  createRaufaserWallTexture,
  createRugTexture,
  createWinterOutsideTexture,
} from './wgTextures';

interface CameraPose {
  readonly position: Vector3;
  readonly quaternion: Quaternion;
}

type FocusPhase = 'explore' | 'entering' | 'focused' | 'exiting';

const FOCUS_TRANSITION_SPEED = 7.5;
const FOCUS_POS_EPSILON_SQ = 0.0001;
const FOCUS_ROT_EPSILON = 0.002;

/**
 * Step 1.1–1.5 German WG student room built exclusively from primitives and procedural textures.
 * Static geometry is batched per material to keep draw calls well under 65.
 * Interactive anchors are kept as independent named Groups registered with InteractionSystem:
 * interact_door, interact_bed, interact_workbench, interact_pc_slot, interact_laptop.
 */
export class WgRoomScene extends BaseScene {
  public readonly id: SceneId = 'wg-room';
  public readonly camera: PerspectiveCamera;

  private readonly eventBus: EventBus;
  private readonly inputManager: InputManager;
  private readonly stateStore: StateStore;
  private readonly staticMatte = new ColorGeometryBatch();
  private readonly staticMetal = new ColorGeometryBatch();
  private readonly staticEmissive = new ColorGeometryBatch();
  private readonly playerController: PlayerController;
  private readonly interactionSystem: InteractionSystem;
  private readonly unsubs: (() => void)[] = [];

  private readonly savedExplorePose: CameraPose = {
    position: new Vector3(),
    quaternion: new Quaternion(),
  };
  private readonly workbenchFocusPose: CameraPose = {
    position: new Vector3(),
    quaternion: new Quaternion(),
  };
  private readonly laptopFocusPose: CameraPose = {
    position: new Vector3(),
    quaternion: new Quaternion(),
  };
  private readonly bedRestFocusPose: CameraPose = {
    position: new Vector3(),
    quaternion: new Quaternion(),
  };
  private readonly reportFocusPose: CameraPose = {
    position: new Vector3(),
    quaternion: new Quaternion(),
  };

  private focusPhase: FocusPhase = 'explore';
  private activeFocusTarget: FocusTarget | null = null;
  private activeFocusPose: CameraPose | null = null;
  private lastDayPhase: DayPhase = 'active';

  private matteMat!: MeshStandardMaterial;
  private metalMat!: MeshStandardMaterial;
  private emissiveMat!: MeshStandardMaterial;
  private pcRig: PcWorkbenchRig | null = null;

  public constructor(
    inputManager: InputManager,
    eventBus: EventBus,
    stateStore: StateStore,
  ) {
    super(new Scene());

    this.eventBus = eventBus;
    this.inputManager = inputManager;
    this.stateStore = stateStore;
    this.scene.background = new Color('#c9d9ea');

    this.camera = new PerspectiveCamera(62, 16 / 9, 0.08, 40);
    this.playerController = new PlayerController(this.camera, inputManager);
    this.interactionSystem = new InteractionSystem(this.camera, eventBus);

    this.computeStaticFocusPoses();

    this.initSharedMaterials();
    this.buildLights();
    this.buildArchitecture();
    this.buildKippWindowAndRadiator();
    this.buildStaticFurnitureAndClutter();
    this.buildInteractiveDoor();
    this.buildInteractiveBed();
    this.buildInteractiveWorkbench();
    this.buildInteractivePcSlot();
    this.buildInteractiveLaptop();
    this.flushStaticBatches();

    this.lastDayPhase = this.stateStore.getState().dayPhase;

    this.unsubs.push(
      this.eventBus.on('focus:exit', () => {
        this.exitFocus();
      }),
      this.stateStore.select(
        (state) => state.dayPhase,
        (nextDayPhase) => {
          this.handleDayPhaseChanged(nextDayPhase);
        },
      ),
    );
  }

  private computeStaticFocusPoses(): void {
    const lookHelper = new PerspectiveCamera();

    // Workbench focus pose (elevated to prevent spare-slot occlusion and frame hinged door + tray)
    this.workbenchFocusPose.position.set(0.64, 1.26, -0.88);
    lookHelper.position.copy(this.workbenchFocusPose.position);
    lookHelper.lookAt(0.64, 0.88, -1.72);
    this.workbenchFocusPose.quaternion.copy(lookHelper.quaternion);

    // Calm bedside camera angle for cinematic sleep transition
    this.bedRestFocusPose.position.set(0.88, 1.05, 0.55);
    lookHelper.position.copy(this.bedRestFocusPose.position);
    lookHelper.lookAt(2.05, 0.55, 0.95);
    this.bedRestFocusPose.quaternion.copy(lookHelper.quaternion);

    // Focus camera aimed cleanly down onto the 3D Tagesbericht notebook on nightstand
    this.reportFocusPose.position.set(2.12, 0.96, -0.45);
    lookHelper.position.copy(this.reportFocusPose.position);
    lookHelper.lookAt(2.2, 0.49, -0.5);
    this.reportFocusPose.quaternion.copy(lookHelper.quaternion);
  }

  private handleDayPhaseChanged(nextDayPhase: DayPhase): void {
    const prev = this.lastDayPhase;
    this.lastDayPhase = nextDayPhase;

    if (nextDayPhase === 'sleeping') {
      this.focusPhase = 'explore';
      this.activeFocusTarget = null;
      this.activeFocusPose = null;
      this.eventBus.emit('focus:changed', { target: null });
      this.camera.position.copy(this.bedRestFocusPose.position);
      this.camera.quaternion.copy(this.bedRestFocusPose.quaternion);
      return;
    }

    if (nextDayPhase === 'report') {
      this.camera.position.copy(this.reportFocusPose.position);
      this.camera.quaternion.copy(this.reportFocusPose.quaternion);
      return;
    }

    if (prev === 'report') {
      this.focusPhase = 'explore';
      this.activeFocusTarget = null;
      this.activeFocusPose = null;
      this.playerController.resetPose();
    }
  }

  private cloneTrackedMaterial(base: MeshStandardMaterial): MeshStandardMaterial {
    return this.tracker.track(base.clone());
  }

  private enterFocus(target: FocusTarget): void {
    if (
      this.focusPhase !== 'explore' ||
      this.stateStore.getState().dayPhase !== 'active'
    ) {
      return;
    }

    if (target === 'workbench') {
      const state = this.stateStore.getState();
      if (!state.story.nebenjobUnlocked) {
        this.eventBus.emit('hud:toast', { message: 'لا توجد زبائن بعد' });
        return;
      }
      if (!state.activeRepair) {
        this.eventBus.emit('hud:toast', {
          message: 'لا زبائن الآن، الزبون التالي يوصل لاحقاً',
        });
        return;
      }
    }

    this.savedExplorePose.position.copy(this.camera.position);
    this.savedExplorePose.quaternion.copy(this.camera.quaternion);

    this.activeFocusTarget = target;
    this.activeFocusPose =
      target === 'laptop' ? this.laptopFocusPose : this.workbenchFocusPose;
    this.focusPhase = 'entering';

    this.eventBus.emit('input:mode', { mode: 'focus' });
    this.eventBus.emit('focus:changed', { target });
  }

  private exitFocus(): void {
    if (this.focusPhase !== 'entering' && this.focusPhase !== 'focused') {
      return;
    }

    this.focusPhase = 'exiting';
    this.activeFocusTarget = null;
    this.eventBus.emit('focus:changed', { target: null });
  }

  private initSharedMaterials(): void {
    this.matteMat = this.tracker.track(
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.82,
        metalness: 0.02,
      }),
    );

    this.metalMat = this.tracker.track(
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.34,
        metalness: 0.72,
      }),
    );

    this.emissiveMat = this.tracker.track(
      new MeshStandardMaterial({
        vertexColors: true,
        emissive: '#ffcf8a',
        emissiveIntensity: 1.4,
        roughness: 0.25,
        metalness: 0.0,
      }),
    );
  }

  private buildLights(): void {
    // Cool winter daylight top bounce + warm oak floor bounce prevents black shadows.
    const hemi = new HemisphereLight('#dceaff', '#a38768', 1.22);
    this.scene.add(hemi);

    // Single shadow-casting light: pale German winter sun shining through the Kipp window.
    const winterSun = new DirectionalLight('#e6f2ff', 1.9);
    winterSun.position.set(-6.8, 4.1, 1.2);
    winterSun.target.position.set(0.35, 0.7, -0.55);
    winterSun.castShadow = true;
    winterSun.shadow.mapSize.width = 1024;
    winterSun.shadow.mapSize.height = 1024;
    winterSun.shadow.camera.near = 2.0;
    winterSun.shadow.camera.far = 14.5;
    winterSun.shadow.camera.left = -3.8;
    winterSun.shadow.camera.right = 3.8;
    winterSun.shadow.camera.top = 3.5;
    winterSun.shadow.camera.bottom = -3.5;
    winterSun.shadow.bias = -0.0006;
    winterSun.shadow.normalBias = 0.025;
    this.scene.add(winterSun, winterSun.target);

    // Non-shadow warm ceiling pendant fill for cozy indoor WG contrast.
    const ceilingGlow = new PointLight('#ffd096', 4.2, 7.2, 1.6);
    ceilingGlow.position.set(0.0, 2.08, -0.2);
    ceilingGlow.castShadow = false;
    this.scene.add(ceilingGlow);

    // Non-shadow warm desk lamp pool right above the repair area.
    const deskGlow = new PointLight('#ffc47a', 2.1, 2.6, 2.0);
    deskGlow.position.set(0.98, 1.12, -1.96);
    deskGlow.castShadow = false;
    this.scene.add(deskGlow);
  }

  private buildArchitecture(): void {
    const parquetTex = this.tracker.track(createParquetTexture());
    const floorGeo = this.tracker.track(new PlaneGeometry(ROOM.width, ROOM.depth));
    const floorMat = this.tracker.track(
      new MeshStandardMaterial({
        map: parquetTex,
        roughness: 0.74,
        metalness: 0.04,
      }),
    );
    const floor = new Mesh(floorGeo, floorMat);
    floor.name = 'room_floor';
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const ceilGeo = this.tracker.track(new PlaneGeometry(ROOM.width, ROOM.depth));
    const ceilMat = this.tracker.track(
      new MeshStandardMaterial({
        color: '#f2eee7',
        roughness: 0.94,
        metalness: 0.0,
      }),
    );
    const ceiling = new Mesh(ceilGeo, ceilMat);
    ceiling.name = 'room_ceiling';
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = ROOM.height;
    ceiling.receiveShadow = true;
    this.scene.add(ceiling);

    const wallTex = this.tracker.track(createRaufaserWallTexture());
    const wallMat = this.tracker.track(
      new MeshStandardMaterial({
        map: wallTex,
        roughness: 0.92,
        metalness: 0.0,
      }),
    );

    const addTexturedWall = (
      name: string,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      castShadow: boolean,
    ): void => {
      const geo = this.tracker.track(new BoxGeometry(w, h, d));
      const mesh = new Mesh(geo, wallMat);
      mesh.name = name;
      mesh.position.set(x, y, z);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };

    const wt = ROOM.wallThickness;
    const h = ROOM.height;

    // North wall (Workbench wall)
    addTexturedWall(
      'wall_north',
      ROOM.width + wt * 2,
      h,
      wt,
      0,
      h / 2,
      ROOM.minZ - wt / 2,
      true,
    );
    // South wall (Door wall)
    addTexturedWall(
      'wall_south',
      ROOM.width + wt * 2,
      h,
      wt,
      0,
      h / 2,
      ROOM.maxZ + wt / 2,
      false,
    );
    // East wall (Bed wall)
    addTexturedWall('wall_east', wt, h, ROOM.depth, ROOM.maxX + wt / 2, h / 2, 0, false);

    // West wall built as 4 solid segments around the real recessed window opening
    const wx = ROOM.minX - wt / 2;
    const belowH = WINDOW_OPENING.minY;
    const aboveH = h - WINDOW_OPENING.maxY;
    const winH = WINDOW_OPENING.maxY - WINDOW_OPENING.minY;
    const northSegDepth = WINDOW_OPENING.minZ - ROOM.minZ;
    const southSegDepth = ROOM.maxZ - WINDOW_OPENING.maxZ;

    addTexturedWall('wall_west_below', wt, belowH, ROOM.depth, wx, belowH / 2, 0, true);
    addTexturedWall(
      'wall_west_above',
      wt,
      aboveH,
      ROOM.depth,
      wx,
      WINDOW_OPENING.maxY + aboveH / 2,
      0,
      true,
    );
    addTexturedWall(
      'wall_west_north',
      wt,
      winH,
      northSegDepth,
      wx,
      WINDOW_OPENING.minY + winH / 2,
      ROOM.minZ + northSegDepth / 2,
      true,
    );
    addTexturedWall(
      'wall_west_south',
      wt,
      winH,
      southSegDepth,
      wx,
      WINDOW_OPENING.minY + winH / 2,
      WINDOW_OPENING.maxZ + southSegDepth / 2,
      true,
    );

    // Wooden baseboards (Sockelleisten)
    const sbColor = '#7d5a3b';
    const sbH = 0.085;
    const sbD = 0.022;
    this.staticMatte.addBox({
      size: [ROOM.width, sbH, sbD],
      pos: [0, sbH / 2, ROOM.minZ + sbD / 2],
      color: sbColor,
    });
    this.staticMatte.addBox({
      size: [sbD, sbH, ROOM.depth],
      pos: [ROOM.minX + sbD / 2, sbH / 2, 0],
      color: sbColor,
    });
    this.staticMatte.addBox({
      size: [sbD, sbH, ROOM.depth],
      pos: [ROOM.maxX - sbD / 2, sbH / 2, 0],
      color: sbColor,
    });
    // South baseboard split around doorway opening [-1.69 .. -0.81]
    this.staticMatte.addBox({
      size: [0.91, sbH, sbD],
      pos: [-2.145, sbH / 2, ROOM.maxZ - sbD / 2],
      color: sbColor,
    });
    this.staticMatte.addBox({
      size: [3.41, sbH, sbD],
      pos: [0.895, sbH / 2, ROOM.maxZ - sbD / 2],
      color: sbColor,
    });

    // Woven rug grounding center walking zone
    const rugTex = this.tracker.track(createRugTexture());
    const rugGeo = this.tracker.track(new BoxGeometry(1.95, 0.012, 1.38));
    const rugMat = this.tracker.track(
      new MeshStandardMaterial({
        map: rugTex,
        roughness: 0.96,
        metalness: 0.0,
      }),
    );
    const rug = new Mesh(rugGeo, rugMat);
    rug.name = 'room_rug';
    rug.position.set(0.05, 0.006, 0.42);
    rug.receiveShadow = true;
    this.scene.add(rug);

    // Ceiling pendant light (Pendelleuchte)
    const cord = new CylinderGeometry(0.008, 0.008, 0.46, 6);
    this.staticMetal.addGeometry(cord, '#2b3038', [0, 2.57, -0.2]);
    cord.dispose();

    const canopy = new CylinderGeometry(0.06, 0.08, 0.04, 12);
    this.staticMetal.addGeometry(canopy, '#374151', [0, 2.78, -0.2]);
    canopy.dispose();

    const shade = new CylinderGeometry(0.09, 0.24, 0.2, 16, 1, false);
    this.staticMatte.addGeometry(shade, '#dfd7ca', [0, 2.26, -0.2]);
    shade.dispose();

    const bulb = new SphereGeometry(0.052, 10, 8);
    this.staticEmissive.addGeometry(bulb, '#ffe4b5', [0, 2.16, -0.2]);
    bulb.dispose();
  }

  private buildKippWindowAndRadiator(): void {
    const winCenterZ = (WINDOW_OPENING.minZ + WINDOW_OPENING.maxZ) / 2;
    const winCenterY = (WINDOW_OPENING.minY + WINDOW_OPENING.maxY) / 2;
    const winW = WINDOW_OPENING.maxZ - WINDOW_OPENING.minZ;
    const winH = WINDOW_OPENING.maxY - WINDOW_OPENING.minY;

    // Winter German outside view backdrop (unlit so it glows naturally cool; never casts shadow)
    const outsideTex = this.tracker.track(createWinterOutsideTexture());
    const outsideGeo = this.tracker.track(new PlaneGeometry(2.5, 2.0));
    const outsideMat = this.tracker.track(
      new MeshBasicMaterial({
        map: outsideTex,
      }),
    );
    const outsidePlane = new Mesh(outsideGeo, outsideMat);
    outsidePlane.name = 'window_outside_backdrop';
    outsidePlane.rotation.y = Math.PI / 2;
    outsidePlane.position.set(ROOM.minX - 0.34, winCenterY + 0.04, winCenterZ);
    this.scene.add(outsidePlane);

    // Window outer frame & white sill (Fensterbrett)
    const frameWhite = '#f4f2ee';
    const xFrame = ROOM.minX - 0.04;
    this.staticMatte.addBox({
      size: [0.28, 0.035, winW + 0.14],
      pos: [ROOM.minX - 0.02, WINDOW_OPENING.minY - 0.01, winCenterZ],
      color: '#f8f6f2',
    });
    this.staticMatte.addBox({
      size: [0.1, 0.055, winW + 0.02],
      pos: [xFrame, WINDOW_OPENING.maxY - 0.02, winCenterZ],
      color: frameWhite,
    });
    this.staticMatte.addBox({
      size: [0.1, winH, 0.055],
      pos: [xFrame, winCenterY, WINDOW_OPENING.minZ + 0.025],
      color: frameWhite,
    });
    this.staticMatte.addBox({
      size: [0.1, winH, 0.055],
      pos: [xFrame, winCenterY, WINDOW_OPENING.maxZ - 0.025],
      color: frameWhite,
    });

    // Kipp tilted inner sash (hinged at bottom, tilted inward ~12 deg toward +X)
    const tiltRad = -0.21;
    const sashX = ROOM.minX + 0.08;
    const sashY = WINDOW_OPENING.minY + winH / 2 + 0.02;
    this.staticMatte.addBox({
      size: [0.055, 0.05, winW - 0.1],
      pos: [
        sashX + Math.sin(-tiltRad) * (winH * 0.48),
        WINDOW_OPENING.maxY - 0.07,
        winCenterZ,
      ],
      rot: [0, 0, tiltRad],
      color: '#ffffff',
    });
    this.staticMatte.addBox({
      size: [0.055, 0.05, winW - 0.1],
      pos: [ROOM.minX - 0.01, WINDOW_OPENING.minY + 0.04, winCenterZ],
      rot: [0, 0, tiltRad],
      color: '#ffffff',
    });
    this.staticMatte.addBox({
      size: [0.055, winH - 0.08, 0.05],
      pos: [sashX, sashY, WINDOW_OPENING.minZ + 0.07],
      rot: [0, 0, tiltRad],
      color: '#ffffff',
    });
    this.staticMatte.addBox({
      size: [0.055, winH - 0.08, 0.05],
      pos: [sashX, sashY, WINDOW_OPENING.maxZ - 0.07],
      rot: [0, 0, tiltRad],
      color: '#ffffff',
    });
    // Center mullion
    this.staticMatte.addBox({
      size: [0.05, winH - 0.08, 0.04],
      pos: [sashX, sashY, winCenterZ],
      rot: [0, 0, tiltRad],
      color: '#f8fafc',
    });
    // Window handle (horizontal-up tilted position)
    this.staticMetal.addBox({
      size: [0.035, 0.11, 0.022],
      pos: [sashX + 0.04, winCenterY + 0.05, winCenterZ + 0.02],
      rot: [0, 0, tiltRad],
      color: '#cbd5e1',
    });

    // Subtle transparent glass pane
    const glassGeo = this.tracker.track(new PlaneGeometry(winW - 0.16, winH - 0.14));
    const glassMat = this.tracker.track(
      new MeshStandardMaterial({
        color: '#d8ecff',
        transparent: true,
        opacity: 0.18,
        roughness: 0.08,
        metalness: 0.15,
      }),
    );
    const glass = new Mesh(glassGeo, glassMat);
    glass.name = 'window_kipp_glass';
    glass.rotation.y = Math.PI / 2;
    glass.rotation.z = tiltRad;
    glass.position.set(sashX, sashY, winCenterZ);
    this.scene.add(glass);

    // Soft side curtains framing window without blocking sunlight
    const curtainColor = '#7d8a96';
    this.staticMatte.addBox({
      size: [0.08, 1.95, 0.28],
      pos: [ROOM.minX + 0.14, 1.48, WINDOW_OPENING.minZ - 0.1],
      color: curtainColor,
    });
    this.staticMatte.addBox({
      size: [0.08, 1.95, 0.28],
      pos: [ROOM.minX + 0.14, 1.48, WINDOW_OPENING.maxZ + 0.1],
      color: curtainColor,
    });
    const rodGeo = new CylinderGeometry(0.014, 0.014, 2.38, 8);
    this.staticMetal.addGeometry(
      rodGeo,
      '#475569',
      [ROOM.minX + 0.15, WINDOW_OPENING.maxY + 0.2, winCenterZ],
      [Math.PI / 2, 0, 0],
    );
    rodGeo.dispose();

    // Ribbed German Heizkörper under the window
    const radX = ROOM.minX + 0.11;
    const ribCount = 12;
    const radSpan = 1.32;
    for (let i = 0; i < ribCount; i += 1) {
      const rz = winCenterZ - radSpan / 2 + (i / (ribCount - 1)) * radSpan;
      this.staticMatte.addBox({
        size: [0.11, 0.62, 0.068],
        pos: [radX, 0.46, rz],
        color: '#f1f3f5',
      });
    }
    // Top & bottom manifold rails
    this.staticMatte.addBox({
      size: [0.075, 0.055, radSpan + 0.08],
      pos: [radX, 0.72, winCenterZ],
      color: '#e5e9ee',
    });
    this.staticMatte.addBox({
      size: [0.075, 0.055, radSpan + 0.08],
      pos: [radX, 0.21, winCenterZ],
      color: '#e5e9ee',
    });
    // Pipes & thermostat valve
    const pipeGeo = new CylinderGeometry(0.014, 0.014, 0.24, 6);
    this.staticMetal.addGeometry(pipeGeo, '#94a3b8', [
      radX - 0.02,
      0.1,
      winCenterZ - 0.66,
    ]);
    this.staticMetal.addGeometry(pipeGeo, '#94a3b8', [
      radX - 0.02,
      0.1,
      winCenterZ + 0.66,
    ]);
    pipeGeo.dispose();
    const valveGeo = new CylinderGeometry(0.028, 0.028, 0.07, 10);
    this.staticMatte.addGeometry(
      valveGeo,
      '#ffffff',
      [radX + 0.02, 0.72, winCenterZ - 0.75],
      [Math.PI / 2, 0, 0],
    );
    valveGeo.dispose();
  }

  private buildStaticFurnitureAndClutter(): void {
    // Tall WG Wardrobe (Kleiderschrank) in North-West corner
    const wdX = -1.96;
    const wdZ = -1.88;
    this.staticMatte.addBox({
      size: [1.06, 2.08, 0.56],
      pos: [wdX, 1.04, wdZ],
      color: '#dfd7ca',
    });
    this.staticMatte.addBox({
      size: [0.49, 1.98, 0.025],
      pos: [wdX - 0.255, 1.04, wdZ + 0.285],
      color: '#e9e3d8',
    });
    this.staticMatte.addBox({
      size: [0.49, 1.98, 0.025],
      pos: [wdX + 0.255, 1.04, wdZ + 0.285],
      color: '#e9e3d8',
    });
    this.staticMetal.addBox({
      size: [0.018, 0.16, 0.03],
      pos: [wdX - 0.055, 1.08, wdZ + 0.31],
      color: '#64748b',
    });
    this.staticMetal.addBox({
      size: [0.018, 0.16, 0.03],
      pos: [wdX + 0.055, 1.08, wdZ + 0.31],
      color: '#64748b',
    });

    // Floating bookshelf above the desk
    this.staticMatte.addBox({
      size: [1.28, 0.04, 0.25],
      pos: [-0.12, 1.56, -2.06],
      color: '#8f6a45',
    });
    this.staticMetal.addBox({
      size: [0.025, 0.11, 0.18],
      pos: [-0.6, 1.49, -2.09],
      color: '#334155',
    });
    this.staticMetal.addBox({
      size: [0.025, 0.11, 0.18],
      pos: [0.36, 1.49, -2.09],
      color: '#334155',
    });

    // Varied books & Ausbildung folders on the floating shelf
    const books: readonly {
      x: number;
      w: number;
      h: number;
      c: string;
      tilt?: number;
    }[] = [
      { x: -0.64, w: 0.045, h: 0.27, c: '#2563eb' },
      { x: -0.585, w: 0.04, h: 0.24, c: '#dc2626' },
      { x: -0.535, w: 0.05, h: 0.26, c: '#1f2937' },
      { x: -0.47, w: 0.045, h: 0.25, c: '#d97706' },
      { x: -0.39, w: 0.05, h: 0.23, c: '#475569', tilt: 0.22 },
      { x: -0.05, w: 0.24, h: 0.05, c: '#0f766e' },
      { x: -0.03, w: 0.21, h: 0.045, c: '#b45309' },
    ];
    for (const b of books) {
      const isFlat = b.w > b.h;
      const by = isFlat ? 1.58 + (b.x > -0.04 ? 0.072 : 0.025) : 1.58 + b.h / 2;
      this.staticMatte.addBox({
        size: [b.w, b.h, 0.18],
        pos: [b.x, by, -2.06],
        rot: b.tilt ? [0, 0, b.tilt] : [0, 0, 0],
        color: b.c,
      });
    }
    // Small storage box + potted plant on shelf
    this.staticMatte.addBox({
      size: [0.24, 0.17, 0.2],
      pos: [0.28, 1.665, -2.06],
      color: '#5c6670',
    });
    const potGeo = new CylinderGeometry(0.052, 0.04, 0.09, 10);
    this.staticMatte.addGeometry(potGeo, '#c27b58', [-0.24, 1.625, -2.05]);
    potGeo.dispose();
    const plantGeo = new SphereGeometry(0.068, 8, 6);
    this.staticMatte.addGeometry(plantGeo, '#4d7c4f', [-0.24, 1.71, -2.05]);
    plantGeo.dispose();

    // Framed German IT poster on North wall
    this.staticMatte.addBox({
      size: [0.58, 0.78, 0.028],
      pos: [0.95, 1.62, -2.18],
      color: '#1e293b',
    });
    const posterTex = this.tracker.track(createPosterTexture());
    const posterGeo = this.tracker.track(new PlaneGeometry(0.51, 0.71));
    const posterMat = this.tracker.track(
      new MeshStandardMaterial({ map: posterTex, roughness: 0.55, metalness: 0.05 }),
    );
    const posterMesh = new Mesh(posterGeo, posterMat);
    posterMesh.name = 'wall_poster';
    posterMesh.position.set(0.95, 1.62, -2.164);
    this.scene.add(posterMesh);

    // Wall clock
    const clockRim = new CylinderGeometry(0.155, 0.155, 0.04, 20);
    this.staticMetal.addGeometry(
      clockRim,
      '#334155',
      [-1.18, 1.98, -2.17],
      [Math.PI / 2, 0, 0],
    );
    clockRim.dispose();
    const clockTex = this.tracker.track(createClockTexture());
    const clockGeo = this.tracker.track(new CircleGeometry(0.14, 20));
    const clockMat = this.tracker.track(
      new MeshStandardMaterial({ map: clockTex, roughness: 0.65, metalness: 0.0 }),
    );
    const clockFace = new Mesh(clockGeo, clockMat);
    clockFace.name = 'wall_clock';
    clockFace.position.set(-1.18, 1.98, -2.148);
    this.scene.add(clockFace);

    // Student desk chair with draped hoodie
    const chX = -0.18;
    const chZ = -0.96;
    const chRot = 0.24;
    this.staticMatte.addBox({
      size: [0.46, 0.06, 0.44],
      pos: [chX, 0.46, chZ],
      rot: [0, chRot, 0],
      color: '#343c47',
    });
    this.staticMatte.addBox({
      size: [0.44, 0.46, 0.06],
      pos: [chX - Math.sin(chRot) * 0.2, 0.72, chZ + Math.cos(chRot) * 0.2],
      rot: [0, chRot, 0],
      color: '#343c47',
    });
    // Draped olive student hoodie over chair backrest
    this.staticMatte.addBox({
      size: [0.38, 0.3, 0.1],
      pos: [chX - Math.sin(chRot) * 0.22, 0.79, chZ + Math.cos(chRot) * 0.22],
      rot: [0.08, chRot, 0],
      color: '#5c6e4e',
    });
    this.staticMetal.addBox({
      size: [0.05, 0.44, 0.05],
      pos: [chX, 0.22, chZ],
      color: '#1f2937',
    });
    this.staticMetal.addBox({
      size: [0.54, 0.035, 0.05],
      pos: [chX, 0.04, chZ],
      rot: [0, chRot, 0],
      color: '#1f2937',
    });
    this.staticMetal.addBox({
      size: [0.05, 0.035, 0.54],
      pos: [chX, 0.04, chZ],
      rot: [0, chRot, 0],
      color: '#1f2937',
    });

    // Desk clutter: coffee mug, desk lamp, small parts tray, cables
    const mugGeo = new CylinderGeometry(0.042, 0.038, 0.095, 12);
    this.staticMatte.addGeometry(mugGeo, '#c94c38', [-0.54, 0.808, -1.52]);
    mugGeo.dispose();

    // Desk lamp on back-right corner (clear of ESD mat)
    const lampBase = new CylinderGeometry(0.072, 0.078, 0.024, 12);
    this.staticMetal.addGeometry(lampBase, '#1e293b', [1.06, 0.772, -2.05]);
    lampBase.dispose();
    this.staticMetal.addBox({
      size: [0.022, 0.38, 0.022],
      pos: [1.05, 0.96, -2.05],
      rot: [0.18, 0, 0.16],
      color: '#334155',
    });
    const lampShade = new CylinderGeometry(0.045, 0.11, 0.11, 12);
    this.staticMatte.addGeometry(
      lampShade,
      '#2d3748',
      [0.98, 1.15, -1.97],
      [0.22, 0, 0.18],
    );
    lampShade.dispose();
    const lampBulb = new SphereGeometry(0.032, 8, 6);
    this.staticEmissive.addGeometry(lampBulb, '#ffe4b5', [0.98, 1.1, -1.96]);
    lampBulb.dispose();

    // Parts organizer & screwdrivers near desk center-back
    this.staticMatte.addBox({
      size: [0.24, 0.032, 0.14],
      pos: [0.24, 0.776, -2.0],
      color: '#475569',
    });
    this.staticMatte.addBox({
      size: [0.026, 0.024, 0.1],
      pos: [0.2, 0.8, -1.98],
      rot: [0, 0.3, 0],
      color: '#ef4444',
    });
    this.staticMatte.addBox({
      size: [0.026, 0.024, 0.1],
      pos: [0.27, 0.8, -2.0],
      rot: [0, -0.2, 0],
      color: '#eab308',
    });

    // Power strip under desk + curved cables trailing to Schuko outlet
    this.staticMatte.addBox({
      size: [0.34, 0.045, 0.08],
      pos: [0.55, 0.023, -2.04],
      color: '#e5e7eb',
    });
    this.staticEmissive.addBox({
      size: [0.028, 0.015, 0.02],
      pos: [0.42, 0.048, -2.04],
      color: '#ef4444',
    });

    const cableCurve = new CatmullRomCurve3([
      new Vector3(0.68, 0.74, -2.06),
      new Vector3(0.76, 0.48, -2.14),
      new Vector3(0.84, 0.25, -2.14),
      new Vector3(0.95, 0.32, -2.16),
    ]);
    const cableGeo = new TubeGeometry(cableCurve, 12, 0.008, 6, false);
    this.staticMetal.addGeometry(cableGeo, '#111827');
    cableGeo.dispose();

    const cableCurve2 = new CatmullRomCurve3([
      new Vector3(0.45, 0.04, -2.04),
      new Vector3(0.65, 0.08, -2.12),
      new Vector3(0.88, 0.2, -2.15),
      new Vector3(0.95, 0.32, -2.16),
    ]);
    const cableGeo2 = new TubeGeometry(cableCurve2, 10, 0.008, 6, false);
    this.staticMetal.addGeometry(cableGeo2, '#1e293b');
    cableGeo2.dispose();

    // German Schuko outlets (North wall under desk & South wall by door) + light switch + intercom
    this.addSchukoOutlet(0.95, 0.32, ROOM.minZ + 0.014, 0);
    this.addSchukoOutlet(-0.62, 0.32, ROOM.maxZ - 0.014, Math.PI);
    // Light switch beside South door
    this.staticMatte.addBox({
      size: [0.09, 0.09, 0.022],
      pos: [-0.62, 1.08, ROOM.maxZ - 0.012],
      color: '#f8fafc',
    });
    this.staticMatte.addBox({
      size: [0.048, 0.056, 0.026],
      pos: [-0.62, 1.08, ROOM.maxZ - 0.018],
      color: '#e2e8f0',
    });
    // Apartment intercom (Gegensprechanlage)
    this.staticMatte.addBox({
      size: [0.11, 0.2, 0.04],
      pos: [-0.62, 1.38, ROOM.maxZ - 0.02],
      color: '#f1f5f9',
    });
    this.staticMatte.addBox({
      size: [0.045, 0.14, 0.025],
      pos: [-0.645, 1.38, ROOM.maxZ - 0.045],
      color: '#e2e8f0',
    });

    // Corner cardboard parcel box (subtle hint of future DHL deliveries)
    this.staticMatte.addBox({
      size: [0.44, 0.32, 0.36],
      pos: [1.82, 0.16, -1.78],
      rot: [0, -0.18, 0],
      color: '#b68e61',
    });
    this.staticMatte.addBox({
      size: [0.45, 0.012, 0.06],
      pos: [1.82, 0.323, -1.78],
      rot: [0, -0.18, 0],
      color: '#d4b48c',
    });

    // Nightstand beside the bed holding the 3D Tagesbericht notebook & pen
    this.staticMatte.addBox({
      size: [0.46, 0.48, 0.42],
      pos: [2.24, 0.24, -0.52],
      color: '#9c734b',
    });
    this.staticMatte.addBox({
      size: [0.42, 0.15, 0.025],
      pos: [2.24, 0.34, -0.735],
      color: '#b48a60',
    });
    // 3D Tagesbericht notebook base & cream paper sheet
    this.staticMatte.addBox({
      size: [0.24, 0.012, 0.32],
      pos: [2.2, 0.486, -0.5],
      rot: [0, 0.12, 0],
      color: '#1e3a5f',
    });
    this.staticMatte.addBox({
      size: [0.215, 0.006, 0.295],
      pos: [2.2, 0.495, -0.5],
      rot: [0, 0.12, 0],
      color: '#f8f5ec',
    });
    this.staticMatte.addBox({
      size: [0.01, 0.01, 0.15],
      pos: [2.33, 0.492, -0.45],
      rot: [0, -0.3, 0],
      color: '#dc2626',
    });
    this.staticMatte.addBox({
      size: [0.09, 0.065, 0.045],
      pos: [2.32, 0.512, -0.66],
      rot: [0, -0.4, 0],
      color: '#334155',
    });

    // Student backpack leaning against South-West corner
    this.staticMatte.addBox({
      size: [0.32, 0.44, 0.18],
      pos: [-2.22, 0.22, 1.88],
      rot: [-0.14, 0.45, 0],
      color: '#3b4a59',
    });
    this.staticMatte.addBox({
      size: [0.24, 0.18, 0.06],
      pos: [-2.16, 0.14, 1.79],
      rot: [-0.14, 0.45, 0],
      color: '#2c3742',
    });

    // Small doormat inside the doorway
    this.staticMatte.addBox({
      size: [0.84, 0.012, 0.48],
      pos: [-1.25, 0.006, 1.74],
      color: '#4b5563',
    });
  }

  private addSchukoOutlet(x: number, y: number, z: number, rotY: number): void {
    this.staticMatte.addBox({
      size: [0.095, 0.095, 0.02],
      pos: [x, y, z],
      rot: [0, rotY, 0],
      color: '#f8fafc',
    });
    const dz = rotY === 0 ? 0.012 : -0.012;
    this.staticMetal.addBox({
      size: [0.042, 0.042, 0.01],
      pos: [x, y, z + dz],
      rot: [0, rotY, 0],
      color: '#1e293b',
    });
  }

  private buildInteractiveDoor(): void {
    // Static white door frame (Zarge) on South wall centered at X = -1.25
    const doorCenterX = -1.25;
    const doorW = 0.88;
    const doorH = 2.04;
    const frameZ = ROOM.maxZ - 0.03;

    this.staticMatte.addBox({
      size: [0.07, doorH + 0.06, 0.1],
      pos: [doorCenterX - doorW / 2 - 0.035, (doorH + 0.06) / 2, frameZ],
      color: '#f4f2ee',
    });
    this.staticMatte.addBox({
      size: [0.07, doorH + 0.06, 0.1],
      pos: [doorCenterX + doorW / 2 + 0.035, (doorH + 0.06) / 2, frameZ],
      color: '#f4f2ee',
    });
    this.staticMatte.addBox({
      size: [doorW + 0.14, 0.07, 0.1],
      pos: [doorCenterX, doorH + 0.035, frameZ],
      color: '#f4f2ee',
    });

    // Independent interact_door group pivoted at hinge edge
    const doorGroup = new Group();
    doorGroup.name = 'interact_door';
    doorGroup.position.set(doorCenterX - doorW / 2, 0, frameZ);

    const leafBatch = new ColorGeometryBatch();
    leafBatch.addBox({
      size: [doorW, doorH, 0.05],
      pos: [doorW / 2, doorH / 2, 0],
      color: '#ebe7e0',
    });
    leafBatch.addBox({
      size: [0.6, 0.72, 0.062],
      pos: [doorW / 2, 1.44, 0],
      color: '#e2ddd4',
    });
    leafBatch.addBox({
      size: [0.6, 0.62, 0.062],
      pos: [doorW / 2, 0.56, 0],
      color: '#e2ddd4',
    });

    const doorMatteMat = this.cloneTrackedMaterial(this.matteMat);
    const doorMetalMat = this.cloneTrackedMaterial(this.metalMat);
    const doorMeshes: Mesh[] = [];

    const leafMesh = leafBatch.buildMesh(
      'interact_door_leaf',
      doorMatteMat,
      this.tracker,
      false,
      true,
    );
    if (leafMesh) {
      doorGroup.add(leafMesh);
      doorMeshes.push(leafMesh);
    }

    const hwBatch = new ColorGeometryBatch();
    hwBatch.addBox({
      size: [0.045, 0.16, 0.07],
      pos: [doorW - 0.09, 1.02, -0.02],
      color: '#94a3b8',
    });
    hwBatch.addBox({
      size: [0.12, 0.024, 0.045],
      pos: [doorW - 0.14, 1.05, -0.055],
      color: '#cbd5e1',
    });
    const hwMesh = hwBatch.buildMesh(
      'interact_door_handle',
      doorMetalMat,
      this.tracker,
      false,
      true,
    );
    if (hwMesh) {
      doorGroup.add(hwMesh);
      doorMeshes.push(hwMesh);
    }

    this.scene.add(doorGroup);
    this.interactionSystem.register(
      'interact_door',
      'الباب',
      doorMeshes,
      [doorMatteMat, doorMetalMat],
      () => {
        this.eventBus.emit('door:interact');
        this.eventBus.emit('hud:toast', {
          message: 'الخروج للدوام والمدينة في مرحلة قادمة',
        });
      },
    );
  }

  private buildInteractiveBed(): void {
    const bedGroup = new Group();
    bedGroup.name = 'interact_bed';
    bedGroup.position.set(2.03, 0, 0.92);

    const batch = new ColorGeometryBatch();
    // Wooden frame + legs + headboard at South end
    batch.addBox({ size: [1.04, 0.14, 2.08], pos: [0, 0.25, 0], color: '#926b46' });
    batch.addBox({
      size: [0.08, 0.18, 0.08],
      pos: [-0.46, 0.09, -0.96],
      color: '#785435',
    });
    batch.addBox({
      size: [0.08, 0.18, 0.08],
      pos: [0.46, 0.09, -0.96],
      color: '#785435',
    });
    batch.addBox({
      size: [0.08, 0.18, 0.08],
      pos: [-0.46, 0.09, 0.96],
      color: '#785435',
    });
    batch.addBox({ size: [0.08, 0.18, 0.08], pos: [0.46, 0.09, 0.96], color: '#785435' });
    batch.addBox({ size: [1.06, 0.56, 0.07], pos: [0, 0.58, 1.02], color: '#87613e' });

    // Mattress + pillow + rumpled duvet blanket + folded throw
    batch.addBox({ size: [0.98, 0.2, 2.0], pos: [0, 0.42, 0], color: '#eef1f5' });
    batch.addBox({
      size: [0.64, 0.14, 0.36],
      pos: [0.02, 0.56, 0.72],
      rot: [0.12, -0.06, 0],
      color: '#dce3eb',
    });
    batch.addBox({
      size: [1.0, 0.11, 1.38],
      pos: [-0.01, 0.54, -0.2],
      rot: [0, 0.03, 0],
      color: '#46637f',
    });
    batch.addBox({
      size: [0.92, 0.08, 0.42],
      pos: [0.02, 0.58, -0.78],
      rot: [0, -0.04, 0],
      color: '#6b7e91',
    });

    const bedMatteMat = this.cloneTrackedMaterial(this.matteMat);
    const mesh = batch.buildMesh(
      'interact_bed_mesh',
      bedMatteMat,
      this.tracker,
      true,
      true,
    );
    if (mesh) {
      bedGroup.add(mesh);
      this.interactionSystem.register(
        'interact_bed',
        STEP_15_STRINGS.bedInteractLabel,
        [mesh],
        [bedMatteMat],
        () => {
          this.eventBus.emit('bed:interact');
        },
      );
    }

    this.scene.add(bedGroup);
  }

  private buildInteractiveWorkbench(): void {
    const deskGroup = new Group();
    deskGroup.name = 'interact_workbench';
    deskGroup.position.set(0.25, 0, -1.78);

    const topBatch = new ColorGeometryBatch();
    topBatch.addBox({ size: [1.85, 0.055, 0.78], pos: [0, 0.7325, 0], color: '#ad8256' });
    // Small cable-routing rear lip
    topBatch.addBox({
      size: [1.85, 0.04, 0.04],
      pos: [0, 0.69, -0.37],
      color: '#8f6944',
    });

    const deskMatteMat = this.cloneTrackedMaterial(this.matteMat);
    const deskMetalMat = this.cloneTrackedMaterial(this.metalMat);
    const deskMeshes: Mesh[] = [];

    const topMesh = topBatch.buildMesh(
      'interact_workbench_top',
      deskMatteMat,
      this.tracker,
      true,
      true,
    );
    if (topMesh) {
      deskGroup.add(topMesh);
      deskMeshes.push(topMesh);
    }

    const legsBatch = new ColorGeometryBatch();
    const legH = 0.705;
    legsBatch.addBox({
      size: [0.05, legH, 0.05],
      pos: [-0.84, legH / 2, -0.31],
      color: '#27303d',
    });
    legsBatch.addBox({
      size: [0.05, legH, 0.05],
      pos: [0.84, legH / 2, -0.31],
      color: '#27303d',
    });
    legsBatch.addBox({
      size: [0.05, legH, 0.05],
      pos: [-0.84, legH / 2, 0.31],
      color: '#27303d',
    });
    legsBatch.addBox({
      size: [0.05, legH, 0.05],
      pos: [0.84, legH / 2, 0.31],
      color: '#27303d',
    });
    legsBatch.addBox({
      size: [1.66, 0.045, 0.04],
      pos: [0, 0.22, -0.31],
      color: '#1f2937',
    });
    legsBatch.addBox({
      size: [0.04, 0.045, 0.6],
      pos: [-0.84, 0.22, 0],
      color: '#1f2937',
    });
    legsBatch.addBox({
      size: [0.04, 0.045, 0.6],
      pos: [0.84, 0.22, 0],
      color: '#1f2937',
    });

    const legsMesh = legsBatch.buildMesh(
      'interact_workbench_frame',
      deskMetalMat,
      this.tracker,
      true,
      true,
    );
    if (legsMesh) {
      deskGroup.add(legsMesh);
      deskMeshes.push(legsMesh);
    }

    this.scene.add(deskGroup);
    this.interactionSystem.register(
      'interact_workbench',
      'طاولة الصيانة',
      deskMeshes,
      [deskMatteMat, deskMetalMat],
      () => {
        this.enterFocus('workbench');
      },
    );
  }

  private buildInteractivePcSlot(): void {
    // Independent repair slot on the right side of the workbench surface (Y = 0.76)
    const slotGroup = new Group();
    slotGroup.name = 'interact_pc_slot';
    slotGroup.position.set(0.68, 0.76, -1.72);

    const esdTex = this.tracker.track(createEsdMatTexture());
    const matGeo = this.tracker.track(new BoxGeometry(0.64, 0.006, 0.48));
    const matMaterial = this.tracker.track(
      new MeshStandardMaterial({ map: esdTex, roughness: 0.78, metalness: 0.05 }),
    );
    const esdMat = new Mesh(matGeo, matMaterial);
    esdMat.name = 'esd_repair_mat';
    esdMat.position.y = 0.003;
    esdMat.receiveShadow = true;
    slotGroup.add(esdMat);

    this.pcRig = new PcWorkbenchRig(
      this.tracker,
      this.camera,
      this.eventBus,
      this.stateStore,
      this.matteMat,
      this.metalMat,
    );
    slotGroup.add(this.pcRig.group);

    const slotMeshes: Mesh[] = [esdMat, ...this.pcRig.exploreRaycastMeshes];

    this.scene.add(slotGroup);
    this.interactionSystem.register(
      'interact_pc_slot',
      'منصة صيانة PC',
      slotMeshes,
      [matMaterial],
      () => {
        this.enterFocus('workbench');
      },
    );
  }

  private buildInteractiveLaptop(): void {
    // Independent laptop on the left side of the workbench surface (Y = 0.76)
    const laptopGroup = new Group();
    laptopGroup.name = 'interact_laptop';
    laptopGroup.position.set(-0.24, 0.76, -1.72);
    laptopGroup.rotation.y = 0.24;

    const bodyBatch = new ColorGeometryBatch();
    // Base deck
    bodyBatch.addBox({ size: [0.36, 0.016, 0.24], pos: [0, 0.008, 0], color: '#334155' });
    // Keyboard inset
    bodyBatch.addBox({
      size: [0.31, 0.006, 0.12],
      pos: [0, 0.017, -0.02],
      color: '#1e293b',
    });
    // Lid tilted back ~108 deg
    const lidRotX = -0.32;
    bodyBatch.addBox({
      size: [0.36, 0.23, 0.012],
      pos: [0, 0.122, -0.145],
      rot: [lidRotX, 0, 0],
      color: '#334155',
    });

    const laptopMetalMat = this.cloneTrackedMaterial(this.metalMat);
    const laptopMeshes: Mesh[] = [];
    const bodyMesh = bodyBatch.buildMesh(
      'interact_laptop_chassis',
      laptopMetalMat,
      this.tracker,
      true,
      true,
    );
    if (bodyMesh) {
      laptopGroup.add(bodyMesh);
      laptopMeshes.push(bodyMesh);
    }

    const screenTex = this.tracker.track(createLaptopScreenTexture());
    const screenGeo = this.tracker.track(new PlaneGeometry(0.325, 0.195));
    const screenMat = this.tracker.track(
      new MeshBasicMaterial({
        map: screenTex,
      }),
    );
    const screenMesh = new Mesh(screenGeo, screenMat);
    screenMesh.name = 'interact_laptop_screen';
    screenMesh.position.set(0, 0.122, -0.137);
    screenMesh.rotation.x = lidRotX;
    laptopGroup.add(screenMesh);
    laptopMeshes.push(screenMesh);

    this.scene.add(laptopGroup);

    // Derive laptop Focus Camera pose directly from the 3D screen world transform.
    laptopGroup.updateMatrixWorld(true);
    const screenCenter = new Vector3();
    screenMesh.getWorldPosition(screenCenter);
    const screenNormal = new Vector3(0, 0, 1).applyQuaternion(
      screenMesh.getWorldQuaternion(new Quaternion()),
    );
    this.laptopFocusPose.position.copy(screenCenter).addScaledVector(screenNormal, 0.56);
    const lookHelper = new PerspectiveCamera();
    lookHelper.position.copy(this.laptopFocusPose.position);
    lookHelper.lookAt(screenCenter);
    this.laptopFocusPose.quaternion.copy(lookHelper.quaternion);

    // Only highlight the metallic chassis so the screen texture stays crisp.
    this.interactionSystem.register(
      'interact_laptop',
      'اللابتوب',
      laptopMeshes,
      [laptopMetalMat],
      () => {
        this.enterFocus('laptop');
      },
    );
  }

  private flushStaticBatches(): void {
    const matteMesh = this.staticMatte.buildMesh(
      'static_matte_batch',
      this.matteMat,
      this.tracker,
      true,
      true,
    );
    if (matteMesh) {
      this.scene.add(matteMesh);
    }

    const metalMesh = this.staticMetal.buildMesh(
      'static_metal_batch',
      this.metalMat,
      this.tracker,
      true,
      true,
    );
    if (metalMesh) {
      this.scene.add(metalMesh);
    }

    const emissiveMesh = this.staticEmissive.buildMesh(
      'static_emissive_batch',
      this.emissiveMat,
      this.tracker,
      false,
      false,
    );
    if (emissiveMesh) {
      this.scene.add(emissiveMesh);
    }
  }

  public enter(): void {
    this.focusPhase = 'explore';
    this.activeFocusTarget = null;
    this.activeFocusPose = null;
    this.playerController.resetPose();
    this.eventBus.emit('input:mode', { mode: 'explore' });
    this.eventBus.emit('focus:changed', { target: null });
  }

  public update(dtSeconds: number): void {
    const dayPhase = this.stateStore.getState().dayPhase;
    const inWorkbenchFocus =
      dayPhase === 'active' &&
      this.activeFocusTarget === 'workbench' &&
      this.focusPhase === 'focused';
    this.pcRig?.update(dtSeconds, inWorkbenchFocus, this.inputManager);

    if (dayPhase !== 'active') {
      return;
    }

    if (this.focusPhase === 'explore') {
      this.playerController.update(dtSeconds);
      this.interactionSystem.update();
      return;
    }

    if (this.focusPhase === 'entering' && this.activeFocusPose) {
      const done = this.lerpCameraToward(this.activeFocusPose, dtSeconds);
      if (done) {
        this.focusPhase = 'focused';
        if (this.activeFocusTarget === 'workbench') {
          this.pcRig?.runHitboxSelfCheck();
        }
      }
      return;
    }

    if (this.focusPhase === 'exiting') {
      const done = this.lerpCameraToward(this.savedExplorePose, dtSeconds);
      if (done) {
        this.focusPhase = 'explore';
        this.activeFocusPose = null;
        this.eventBus.emit('input:mode', { mode: 'explore' });
      }
    }
  }

  private lerpCameraToward(target: CameraPose, dtSeconds: number): boolean {
    const t = 1 - Math.exp(-FOCUS_TRANSITION_SPEED * dtSeconds);
    this.camera.position.lerp(target.position, t);
    this.camera.quaternion.slerp(target.quaternion, t);

    const posDistSq = this.camera.position.distanceToSquared(target.position);
    const angleRemaining = this.camera.quaternion.angleTo(target.quaternion);

    if (posDistSq <= FOCUS_POS_EPSILON_SQ && angleRemaining <= FOCUS_ROT_EPSILON) {
      this.camera.position.copy(target.position);
      this.camera.quaternion.copy(target.quaternion);
      return true;
    }

    return false;
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = Math.max(0.1, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  public exit(): void {
    this.focusPhase = 'explore';
    this.activeFocusTarget = null;
    this.activeFocusPose = null;
    this.eventBus.emit('focus:changed', { target: null });
    this.eventBus.emit('input:mode', { mode: 'explore' });
  }

  public override dispose(): void {
    this.pcRig?.dispose();
    this.pcRig = null;
    this.interactionSystem.dispose();
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    super.dispose();
  }
}
