import type { SceneId } from '../data/constants';
import type { BaseScene } from '../scenes/BaseScene';
import type { Engine, RenderStats } from './Engine';
import type { EventBus } from './EventBus';
import type { StateStore } from './StateStore';

export type SceneFactory = () => BaseScene;

/**
 * Coordinates scene lifecycle and guarantees the previous scene's GPU resources
 * are exited and disposed before entering the next scene.
 */
export class SceneManager {
  private readonly engine: Engine;
  private readonly eventBus: EventBus;
  private readonly stateStore: StateStore;
  private readonly factories = new Map<SceneId, SceneFactory>();
  private readonly unsubSceneRequest: () => void;
  private activeScene: BaseScene | null = null;

  public constructor(engine: Engine, eventBus: EventBus, stateStore: StateStore) {
    this.engine = engine;
    this.eventBus = eventBus;
    this.stateStore = stateStore;

    this.unsubSceneRequest = this.eventBus.on('scene:request', ({ sceneId }) => {
      this.switchTo(sceneId);
    });
  }

  public register(sceneId: SceneId, factory: SceneFactory): void {
    this.factories.set(sceneId, factory);
  }

  public switchTo(sceneId: SceneId): void {
    const factory = this.factories.get(sceneId);
    if (!factory) {
      throw new Error(`Scene factory not registered for sceneId: ${sceneId}`);
    }

    if (this.activeScene) {
      this.activeScene.exit();
      this.activeScene.dispose();
      this.activeScene = null;
    }

    const nextScene = factory();
    const { width, height } = this.engine.getSize();
    nextScene.resize(width, height);
    nextScene.enter();

    this.activeScene = nextScene;
    this.stateStore.setActiveScene(sceneId);
  }

  public update(dtSeconds: number): void {
    if (!this.activeScene) {
      return;
    }

    this.activeScene.update(dtSeconds);
    this.engine.render(this.activeScene.scene, this.activeScene.camera);
  }

  public resize(width: number, height: number): void {
    this.activeScene?.resize(width, height);
  }

  public getRenderStats(): RenderStats {
    return this.engine.getRenderStats();
  }

  public dispose(): void {
    this.unsubSceneRequest();
    if (this.activeScene) {
      this.activeScene.exit();
      this.activeScene.dispose();
      this.activeScene = null;
    }
    this.factories.clear();
  }
}
