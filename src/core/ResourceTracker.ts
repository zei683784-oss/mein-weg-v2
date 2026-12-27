import type { BufferGeometry, Material, Texture } from 'three';

type DisposableResource = BufferGeometry | Material | Texture;

/**
 * Tracks GPU resources owned by a single scene so they can be disposed cleanly
 * on scene teardown without leaking WebGL memory.
 */
export class ResourceTracker {
  private readonly resources = new Set<DisposableResource>();

  public track<T extends DisposableResource>(resource: T): T {
    this.resources.add(resource);
    return resource;
  }

  public trackAll<T extends DisposableResource>(resources: readonly T[]): readonly T[] {
    for (const resource of resources) {
      this.resources.add(resource);
    }
    return resources;
  }

  public untrack(resource: DisposableResource): void {
    this.resources.delete(resource);
  }

  public get count(): number {
    return this.resources.size;
  }

  public disposeAll(): void {
    for (const resource of this.resources) {
      resource.dispose();
    }
    this.resources.clear();
  }
}
