import {
  BoxGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ResourceTracker } from '../core/ResourceTracker';

export interface BoxSpec {
  readonly size: readonly [number, number, number];
  readonly pos: readonly [number, number, number];
  readonly rot?: readonly [number, number, number];
  readonly color: string;
}

const tempPos = new Vector3();
const tempEuler = new Quaternion();
const tempScale = new Vector3(1, 1, 1);
const tempMatrix = new Matrix4();
const tempColor = new Color();

function toEulerQuaternion(rot?: readonly [number, number, number]): Quaternion {
  tempEuler.set(0, 0, 0, 1);
  if (!rot) {
    return tempEuler;
  }

  const rx = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), rot[0]);
  const ry = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rot[1]);
  const rz = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), rot[2]);
  tempEuler.multiply(ry).multiply(rx).multiply(rz);
  return tempEuler;
}

function normalizeForColorMerge(
  geometry: BufferGeometry,
  colorHex: string,
): BufferGeometry {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  if (!nonIndexed.hasAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }

  const posAttr = nonIndexed.getAttribute('position');
  const vertexCount = posAttr.count;
  tempColor.set(colorHex);

  const colors = new Float32Array(vertexCount * 3);
  for (let i = 0; i < vertexCount; i += 1) {
    const offset = i * 3;
    colors[offset] = tempColor.r;
    colors[offset + 1] = tempColor.g;
    colors[offset + 2] = tempColor.b;
  }
  nonIndexed.setAttribute('color', new Float32BufferAttribute(colors, 3));

  // Keep attribute sets uniform across merged primitives.
  if (nonIndexed.hasAttribute('uv')) {
    nonIndexed.deleteAttribute('uv');
  }

  return nonIndexed;
}

/**
 * Batches multiple colored primitives sharing one vertexColors material into a single draw call.
 */
export class ColorGeometryBatch {
  private readonly parts: BufferGeometry[] = [];

  public addBox(spec: BoxSpec): this {
    const base = new BoxGeometry(spec.size[0], spec.size[1], spec.size[2]);
    tempPos.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    tempMatrix.compose(tempPos, toEulerQuaternion(spec.rot), tempScale);
    base.applyMatrix4(tempMatrix);

    this.parts.push(normalizeForColorMerge(base, spec.color));
    base.dispose();
    return this;
  }

  public addGeometry(
    geometry: BufferGeometry,
    colorHex: string,
    pos?: readonly [number, number, number],
    rot?: readonly [number, number, number],
  ): this {
    const copy = geometry.clone();
    if (pos) {
      tempPos.set(pos[0], pos[1], pos[2]);
    } else {
      tempPos.set(0, 0, 0);
    }
    tempMatrix.compose(tempPos, toEulerQuaternion(rot), tempScale);
    copy.applyMatrix4(tempMatrix);

    this.parts.push(normalizeForColorMerge(copy, colorHex));
    copy.dispose();
    return this;
  }

  public buildMesh(
    name: string,
    material: Material,
    tracker: ResourceTracker,
    castShadow: boolean,
    receiveShadow: boolean,
  ): Mesh | null {
    if (this.parts.length === 0) {
      return null;
    }

    const merged = mergeGeometries(this.parts, false);
    for (const part of this.parts) {
      part.dispose();
    }
    this.parts.length = 0;

    tracker.track(merged);
    const mesh = new Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  }
}
