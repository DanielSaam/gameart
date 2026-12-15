import { uid } from '../shared/ids';

export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

/** A polygon (3+ corners, counter-clockwise seen from outside) with per-corner UVs. */
export interface Face {
  v: number[];
  uv: Vec2[];
  /** Material id. */
  m: string;
}

export interface MeshData {
  verts: Vec3[];
  faces: Face[];
}

export interface ModelObject {
  id: string;
  name: string;
  mesh: MeshData;
  position: Vec3;
  /** Euler XYZ in radians. */
  rotation: Vec3;
  scale: Vec3;
  visible: boolean;
}

export interface MaterialTexture {
  /** PNG as data URL. */
  png: string;
  name: string;
  width: number;
  height: number;
  /** Id of the pixel editor project it came from (to refresh it later). */
  pixelProjectId?: string;
  pixelFrame?: number;
}

export interface Material3D {
  id: string;
  name: string;
  /** #rrggbb, multiplied with the texture. */
  color: string;
  texture?: MaterialTexture;
}

export interface ModelDoc {
  format: 'gameart-model';
  version: 1;
  id: string;
  name: string;
  materials: Material3D[];
  objects: ModelObject[];
}

export const DEFAULT_COLORS = ['#c8c8d0', '#e05a47', '#f2b04a', '#7cc35a', '#4a9fe0', '#8b6bd6', '#7a5235', '#3b3b46'];

export function createMaterial(name: string, color: string): Material3D {
  return { id: uid('m'), name, color };
}

export function createModelDoc(name = 'Modell'): ModelDoc {
  return { format: 'gameart-model', version: 1, id: uid('d'), name, materials: [createMaterial('Grau', DEFAULT_COLORS[0])], objects: [] };
}

export function createObject(name: string, mesh: MeshData, position: Vec3 = [0, 0, 0]): ModelObject {
  return { id: uid('o'), name, mesh, position, rotation: [0, 0, 0], scale: [1, 1, 1], visible: true };
}

export function cloneMesh(m: MeshData): MeshData {
  return { verts: m.verts.map((v) => [...v] as Vec3), faces: m.faces.map((f) => ({ v: [...f.v], uv: f.uv.map((u) => [...u] as Vec2), m: f.m })) };
}

export function serializeModel(doc: ModelDoc): string {
  return JSON.stringify(doc);
}

export function deserializeModel(json: string): ModelDoc {
  let d: ModelDoc;
  try {
    d = JSON.parse(json);
  } catch {
    throw new Error('Datei ist kein gültiges Projekt.');
  }
  if (d?.format !== 'gameart-model' || !Array.isArray(d.objects) || !Array.isArray(d.materials)) throw new Error('Datei ist kein 3D-Projekt dieser App.');
  if (d.version > 1) throw new Error('Projekt stammt aus einer neueren Version der App.');
  if (!d.materials.length) d.materials.push(createMaterial('Grau', DEFAULT_COLORS[0]));
  const mats = new Set(d.materials.map((m) => m.id));
  for (const o of d.objects) for (const f of o.mesh.faces) if (!mats.has(f.m)) f.m = d.materials[0].id;
  return d;
}
