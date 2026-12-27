import {
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
} from 'three';
import type { SceneId } from '../data/constants';
import { BaseScene } from './BaseScene';

function createGridFloorTexture(): CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d7dce3';
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = '#b9c3cf';
    ctx.lineWidth = 2;
    const step = size / 8;
    for (let i = 0; i <= 8; i += 1) {
      const pos = i * step;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(size, pos);
      ctx.stroke();
    }

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, size, size);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(8, 8);
  return texture;
}

/**
 * Step 0.2 benchmark scene: pure primitives, balanced daylight lighting,
 * and exactly one shadow-casting directional light (1024px shadow map).
 */
export class BootTestScene extends BaseScene {
  public readonly id: SceneId = 'boot';
  public readonly camera: PerspectiveCamera;
  private readonly heroGroup = new Group();
  private readonly floatingBlocks: Mesh[] = [];
  private elapsedSeconds = 0;

  public constructor() {
    super(new Scene());

    this.scene.background = new Color('#cbd8e6');
    this.scene.fog = new Fog('#cbd8e6', 10, 26);

    this.camera = new PerspectiveCamera(50, 16 / 9, 0.1, 50);
    this.camera.position.set(4.6, 3.0, 5.4);
    this.camera.lookAt(0, 1.0, 0);

    this.buildLights();
    this.buildEnvironment();
    this.buildHeroAssembly();
  }

  private buildLights(): void {
    const hemiLight = new HemisphereLight('#f8fbff', '#6c7a89', 1.15);
    this.scene.add(hemiLight);

    const sunLight = new DirectionalLight('#fff4e0', 1.85);
    sunLight.position.set(5, 8, 5);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 1;
    sunLight.shadow.camera.far = 22;
    sunLight.shadow.camera.left = -5;
    sunLight.shadow.camera.right = 5;
    sunLight.shadow.camera.top = 5;
    sunLight.shadow.camera.bottom = -5;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    this.scene.add(sunLight);
  }

  private buildEnvironment(): void {
    const floorTexture = this.tracker.track(createGridFloorTexture());
    const floorGeo = this.tracker.track(new PlaneGeometry(24, 24));
    const floorMat = this.tracker.track(
      new MeshStandardMaterial({
        map: floorTexture,
        roughness: 0.85,
        metalness: 0.0,
      }),
    );

    const floorMesh = new Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    this.scene.add(floorMesh);

    const plinthGeo = this.tracker.track(new BoxGeometry(2.8, 0.2, 1.8));
    const plinthMat = this.tracker.track(
      new MeshStandardMaterial({
        color: '#8f6b47',
        roughness: 0.72,
        metalness: 0.05,
      }),
    );
    const plinth = new Mesh(plinthGeo, plinthMat);
    plinth.position.set(0, 0.1, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.scene.add(plinth);
  }

  private buildHeroAssembly(): void {
    this.heroGroup.position.set(0, 0.2, 0);
    this.scene.add(this.heroGroup);

    const towerGeo = this.tracker.track(new BoxGeometry(0.65, 1.35, 1.15));
    const towerMat = this.tracker.track(
      new MeshStandardMaterial({
        color: '#334155',
        roughness: 0.42,
        metalness: 0.55,
      }),
    );
    const tower = new Mesh(towerGeo, towerMat);
    tower.position.set(-0.65, 0.675, 0);
    tower.castShadow = true;
    tower.receiveShadow = true;
    this.heroGroup.add(tower);

    const accentPanelGeo = this.tracker.track(new BoxGeometry(0.06, 0.95, 0.75));
    const accentPanelMat = this.tracker.track(
      new MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.35,
        roughness: 0.25,
        metalness: 0.3,
      }),
    );
    const accentPanel = new Mesh(accentPanelGeo, accentPanelMat);
    accentPanel.position.set(-0.31, 0.68, 0);
    this.heroGroup.add(accentPanel);

    const monitorBaseGeo = this.tracker.track(new BoxGeometry(0.5, 0.06, 0.4));
    const monitorStandGeo = this.tracker.track(new BoxGeometry(0.1, 0.45, 0.08));
    const monitorFrameGeo = this.tracker.track(new BoxGeometry(1.15, 0.7, 0.07));
    const screenGeo = this.tracker.track(new BoxGeometry(1.03, 0.58, 0.02));

    const darkMat = this.tracker.track(
      new MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.48,
        metalness: 0.45,
      }),
    );
    const screenMat = this.tracker.track(
      new MeshStandardMaterial({
        color: '#0f172a',
        emissive: '#22c55e',
        emissiveIntensity: 0.22,
        roughness: 0.2,
        metalness: 0.1,
      }),
    );

    const monitorBase = new Mesh(monitorBaseGeo, darkMat);
    monitorBase.position.set(0.55, 0.03, -0.15);
    monitorBase.castShadow = true;
    monitorBase.receiveShadow = true;

    const monitorStand = new Mesh(monitorStandGeo, darkMat);
    monitorStand.position.set(0.55, 0.28, -0.22);
    monitorStand.castShadow = true;

    const monitorFrame = new Mesh(monitorFrameGeo, darkMat);
    monitorFrame.position.set(0.55, 0.72, -0.18);
    monitorFrame.castShadow = true;

    const screen = new Mesh(screenGeo, screenMat);
    screen.position.set(0.55, 0.72, -0.14);

    this.heroGroup.add(monitorBase, monitorStand, monitorFrame, screen);

    const blockGeo = this.tracker.track(new BoxGeometry(0.28, 0.16, 0.5));
    const gpuMat = this.tracker.track(
      new MeshStandardMaterial({
        color: '#22c55e',
        roughness: 0.35,
        metalness: 0.35,
      }),
    );
    const ramMat = this.tracker.track(
      new MeshStandardMaterial({
        color: '#f59e0b',
        roughness: 0.32,
        metalness: 0.4,
      }),
    );

    const blockSpecs: readonly {
      readonly pos: readonly [number, number, number];
      readonly mat: MeshStandardMaterial;
    }[] = [
      { pos: [0.35, 1.48, 0.42], mat: gpuMat },
      { pos: [0.88, 1.56, 0.25], mat: ramMat },
      { pos: [-0.92, 1.72, -0.25], mat: ramMat },
    ];

    for (const spec of blockSpecs) {
      const block = new Mesh(blockGeo, spec.mat);
      block.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      block.castShadow = true;
      this.heroGroup.add(block);
      this.floatingBlocks.push(block);
    }
  }

  public enter(): void {
    this.elapsedSeconds = 0;
  }

  public update(dtSeconds: number): void {
    this.elapsedSeconds += dtSeconds;

    const orbitAngle = this.elapsedSeconds * 0.28;
    const radius = 5.8;
    this.camera.position.set(
      Math.sin(orbitAngle) * radius,
      2.85 + Math.sin(this.elapsedSeconds * 0.5) * 0.15,
      Math.cos(orbitAngle) * radius,
    );
    this.camera.lookAt(0, 0.9, 0);

    for (let i = 0; i < this.floatingBlocks.length; i += 1) {
      const block = this.floatingBlocks[i];
      if (!block) {
        continue;
      }
      block.rotation.y = this.elapsedSeconds * (0.7 + i * 0.2);
      block.position.y = 1.48 + i * 0.08 + Math.sin(this.elapsedSeconds * 2 + i) * 0.07;
    }
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = Math.max(0.1, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  public exit(): void {
    this.floatingBlocks.length = 0;
  }
}
