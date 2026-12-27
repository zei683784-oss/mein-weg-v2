import {
  Color,
  Raycaster,
  Vector2,
  type Intersection,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type PerspectiveCamera,
} from 'three';
import type { EventBus, InteractTarget, InteractableId } from '../core/EventBus';

const INTERACT_MAX_DISTANCE = 2.4;
const HIGHLIGHT_COLOR = new Color('#38bdf8');
const HIGHLIGHT_INTENSITY = 0.24;

interface HighlightMaterialState {
  readonly material: MeshStandardMaterial;
  readonly baseEmissive: Color;
  readonly baseIntensity: number;
}

interface RegisteredInteractable {
  readonly target: InteractTarget;
  readonly materials: readonly HighlightMaterialState[];
  readonly onActivate: () => void;
}

/**
 * Zero-allocation center-reticle raycast system targeting ONLY registered interactive meshes.
 * Highlights using cloned per-object MeshStandardMaterials provided at registration time
 * so shared/batched scene materials are never mutated.
 */
export class InteractionSystem {
  private readonly camera: PerspectiveCamera;
  private readonly eventBus: EventBus;
  private readonly raycaster = new Raycaster();
  private readonly centerNdc = new Vector2(0, 0);
  private readonly hits: Intersection[] = [];
  private readonly raycastMeshes: Mesh[] = [];
  private readonly meshToEntry = new Map<Object3D, RegisteredInteractable>();
  private readonly unsubs: (() => void)[] = [];

  private activeEntry: RegisteredInteractable | null = null;
  private enabled = true;

  public constructor(camera: PerspectiveCamera, eventBus: EventBus) {
    this.camera = camera;
    this.eventBus = eventBus;

    this.raycaster.near = 0.05;
    this.raycaster.far = INTERACT_MAX_DISTANCE;

    this.unsubs.push(
      this.eventBus.on('interact:trigger', () => {
        if (this.enabled && this.activeEntry) {
          this.activeEntry.onActivate();
        }
      }),
      this.eventBus.on('input:mode', ({ mode }) => {
        this.setEnabled(mode === 'explore');
      }),
    );
  }

  public register(
    id: InteractableId,
    label: string,
    meshes: readonly Mesh[],
    highlightMaterials: readonly MeshStandardMaterial[],
    onActivate: () => void,
  ): void {
    const matStates: HighlightMaterialState[] = highlightMaterials.map((material) => ({
      material,
      baseEmissive: material.emissive.clone(),
      baseIntensity: material.emissiveIntensity,
    }));

    const entry: RegisteredInteractable = {
      target: { id, label },
      materials: matStates,
      onActivate,
    };

    for (const mesh of meshes) {
      this.raycastMeshes.push(mesh);
      this.meshToEntry.set(mesh, entry);
    }
  }

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) {
      return;
    }

    this.enabled = enabled;
    if (!enabled) {
      this.setActiveEntry(null);
    }
  }

  public update(): void {
    if (!this.enabled || this.raycastMeshes.length === 0) {
      return;
    }

    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.centerNdc, this.camera);

    this.hits.length = 0;
    this.raycaster.intersectObjects(this.raycastMeshes, false, this.hits);

    const firstHit = this.hits[0];
    const nextEntry = firstHit ? (this.meshToEntry.get(firstHit.object) ?? null) : null;

    if (nextEntry !== this.activeEntry) {
      this.setActiveEntry(nextEntry);
    }
  }

  private setActiveEntry(nextEntry: RegisteredInteractable | null): void {
    if (this.activeEntry) {
      this.applyHighlight(this.activeEntry, false);
    }

    this.activeEntry = nextEntry;

    if (this.activeEntry) {
      this.applyHighlight(this.activeEntry, true);
      this.eventBus.emit('interact:target', { target: this.activeEntry.target });
    } else {
      this.eventBus.emit('interact:target', { target: null });
    }
  }

  private applyHighlight(entry: RegisteredInteractable, active: boolean): void {
    for (const state of entry.materials) {
      if (active) {
        state.material.emissive.copy(HIGHLIGHT_COLOR);
        state.material.emissiveIntensity = HIGHLIGHT_INTENSITY;
      } else {
        state.material.emissive.copy(state.baseEmissive);
        state.material.emissiveIntensity = state.baseIntensity;
      }
    }
  }

  public dispose(): void {
    if (this.activeEntry) {
      this.applyHighlight(this.activeEntry, false);
      this.activeEntry = null;
    }
    this.eventBus.emit('interact:target', { target: null });

    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
    this.raycastMeshes.length = 0;
    this.meshToEntry.clear();
    this.hits.length = 0;
  }
}
