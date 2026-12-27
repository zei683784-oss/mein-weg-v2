import type { Camera, Scene } from 'three';
import { ResourceTracker } from '../core/ResourceTracker';
import type { SceneId } from '../data/constants';

export abstract class BaseScene {
  public abstract readonly id: SceneId;
  public readonly scene: Scene;
  public abstract readonly camera: Camera;
  protected readonly tracker = new ResourceTracker();

  protected constructor(scene: Scene) {
    this.scene = scene;
  }

  public abstract enter(): void;
  public abstract update(dtSeconds: number): void;
  public abstract resize(width: number, height: number): void;
  public abstract exit(): void;

  public dispose(): void {
    this.tracker.disposeAll();
  }
}
