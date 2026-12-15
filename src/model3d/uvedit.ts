import { boxUV } from './meshops';
import type { MeshData, Vec2 } from './model';

/** A UV point = all face corners (of the edited faces) sharing a vertex and the same UV. */
export interface UvPoint {
  uv: Vec2;
  corners: [face: number, corner: number][];
}

export interface UvRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

const EPS = 1e-5;

export function uvPoints(mesh: MeshData, faces: Iterable<number>): UvPoint[] {
  const map = new Map<string, UvPoint>();
  for (const fi of faces) {
    const f = mesh.faces[fi];
    f.v.forEach((vi, ci) => {
      const uv = f.uv[ci];
      const key = `${vi}|${Math.round(uv[0] / EPS)}|${Math.round(uv[1] / EPS)}`;
      let p = map.get(key);
      if (!p) map.set(key, (p = { uv: [uv[0], uv[1]], corners: [] }));
      p.corners.push([fi, ci]);
    });
  }
  return [...map.values()];
}

export function uvBounds(mesh: MeshData, faces: Iterable<number>): UvRect {
  const r: UvRect = { u0: Infinity, v0: Infinity, u1: -Infinity, v1: -Infinity };
  for (const fi of faces)
    for (const [u, v] of mesh.faces[fi].uv) {
      r.u0 = Math.min(r.u0, u);
      r.v0 = Math.min(r.v0, v);
      r.u1 = Math.max(r.u1, u);
      r.v1 = Math.max(r.v1, v);
    }
  return r;
}

/** Applies fn to every UV of the faces. */
export function mapUVs(mesh: MeshData, faces: Iterable<number>, fn: (uv: Vec2) => Vec2): void {
  for (const fi of faces) {
    const f = mesh.faces[fi];
    f.uv = f.uv.map((uv) => fn(uv));
  }
}

function center(r: UvRect): Vec2 {
  return [(r.u0 + r.u1) / 2, (r.v0 + r.v1) / 2];
}

export function translateUVs(mesh: MeshData, faces: number[], du: number, dv: number): void {
  mapUVs(mesh, faces, ([u, v]) => [u + du, v + dv]);
}

/** Rotates by quarter turns (positive = counter-clockwise) around the bounds center. */
export function rotateUVs(mesh: MeshData, faces: number[], quarterTurns: number): void {
  const [cu, cv] = center(uvBounds(mesh, faces));
  const q = ((quarterTurns % 4) + 4) % 4;
  mapUVs(mesh, faces, ([u, v]) => {
    let x = u - cu;
    let y = v - cv;
    for (let i = 0; i < q; i++) [x, y] = [-y, x];
    return [cu + x, cv + y];
  });
}

export function flipUVs(mesh: MeshData, faces: number[], axis: 'u' | 'v'): void {
  const [cu, cv] = center(uvBounds(mesh, faces));
  mapUVs(mesh, faces, ([u, v]) => (axis === 'u' ? [2 * cu - u, v] : [u, 2 * cv - v]));
}

export function scaleUVs(mesh: MeshData, faces: number[], factor: number): void {
  const [cu, cv] = center(uvBounds(mesh, faces));
  mapUVs(mesh, faces, ([u, v]) => [cu + (u - cu) * factor, cv + (v - cv) * factor]);
}

/** Rounds UVs to the texel grid (pixel corners) of a w×h texture. */
export function snapUVs(mesh: MeshData, faces: number[], w: number, h: number): void {
  mapUVs(mesh, faces, ([u, v]) => [Math.round(u * w) / w, Math.round(v * h) / h]);
}

/**
 * Fits the faces into a rectangle of the texture (e.g. one tile of an atlas).
 * together: the faces keep their layout and are fitted as one island.
 * separately: every face gets a fresh box projection and fills the rectangle on its own
 * (all sides of a crate showing the same tile).
 */
export function fitUVs(mesh: MeshData, faces: number[], rect: UvRect, separately = false): void {
  const fit = (fs: number[]) => {
    const b = uvBounds(mesh, fs);
    const su = b.u1 - b.u0 > EPS ? (rect.u1 - rect.u0) / (b.u1 - b.u0) : 0;
    const sv = b.v1 - b.v0 > EPS ? (rect.v1 - rect.v0) / (b.v1 - b.v0) : 0;
    mapUVs(mesh, fs, ([u, v]) => [rect.u0 + (u - b.u0) * su, rect.v0 + (v - b.v0) * sv]);
  };
  if (separately) {
    boxUV(mesh, faces);
    for (const f of faces) fit([f]);
  } else fit(faces);
}

/** Normalizes a rectangle drawn in any direction. */
export function normRect(a: Vec2, b: Vec2): UvRect {
  return { u0: Math.min(a[0], b[0]), v0: Math.min(a[1], b[1]), u1: Math.max(a[0], b[0]), v1: Math.max(a[1], b[1]) };
}
