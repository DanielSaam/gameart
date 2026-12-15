import type { Face, MeshData, Vec2, Vec3 } from './model';

/* ---------- small vector helpers ---------- */
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export function normalize(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}
function centroid<T extends number[]>(pts: T[]): T {
  const c = pts[0].map(() => 0) as T;
  for (const p of pts) for (let i = 0; i < c.length; i++) c[i] += p[i] / pts.length;
  return c;
}

/** Newell normal: robust for any (even slightly non-planar) polygon. */
export function faceNormal(mesh: MeshData, f: Face): Vec3 {
  const n: Vec3 = [0, 0, 0];
  for (let i = 0; i < f.v.length; i++) {
    const a = mesh.verts[f.v[i]];
    const b = mesh.verts[f.v[(i + 1) % f.v.length]];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return normalize(n);
}

export function faceCenter(mesh: MeshData, f: Face): Vec3 {
  return centroid(f.v.map((i) => mesh.verts[i]));
}

/** Makes every face point away from the origin (for convex primitives). */
export function orientOutward(mesh: MeshData): void {
  for (const f of mesh.faces) if (dot(faceNormal(mesh, f), faceCenter(mesh, f)) < 0) flipFace(f);
}

function flipFace(f: Face): void {
  f.v.reverse();
  f.uv.reverse();
}

/**
 * Box projection: each face gets UVs from the axis plane its normal faces
 * most. 1 unit = one texture repeat, so all faces share the same texel density
 * (what you want for pixel textures). V points up on walls.
 */
export function boxUV(mesh: MeshData, faces: Iterable<number> = mesh.faces.keys()): void {
  for (const fi of faces) {
    const f = mesh.faces[fi];
    const n = faceNormal(mesh, f);
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);
    f.uv = f.v.map((vi) => {
      const [x, y, z] = mesh.verts[vi];
      if (ay >= ax && ay >= az) return [x + 0.5, (n[1] > 0 ? -z : z) + 0.5];
      if (ax >= az) return [(n[0] > 0 ? -z : z) + 0.5, y + 0.5];
      return [(n[2] > 0 ? x : -x) + 0.5, y + 0.5];
    });
  }
}

/** Drops vertices no face uses and renumbers. Returns old→new index map (-1 = removed). */
export function removeUnusedVerts(mesh: MeshData): number[] {
  const used = new Array<boolean>(mesh.verts.length).fill(false);
  for (const f of mesh.faces) for (const v of f.v) used[v] = true;
  const map: number[] = [];
  const verts: Vec3[] = [];
  mesh.verts.forEach((v, i) => {
    if (used[i]) {
      map[i] = verts.length;
      verts.push(v);
    } else map[i] = -1;
  });
  mesh.verts = verts;
  for (const f of mesh.faces) f.v = f.v.map((v) => map[v]);
  return map;
}

export function facesToVerts(mesh: MeshData, faces: Iterable<number>): Set<number> {
  const s = new Set<number>();
  for (const fi of faces) for (const v of mesh.faces[fi]?.v ?? []) s.add(v);
  return s;
}

/**
 * Extrudes a set of faces as one region by `distance` along the averaged
 * normals. Side walls are created along the region border. The extruded faces
 * keep their indices, so the selection stays valid.
 */
export function extrudeFaces(mesh: MeshData, faces: number[], distance: number): void {
  if (!faces.length) return;
  const region = new Set(faces);
  // directed edges inside the region
  const edgeKey = (a: number, b: number) => a + ',' + b;
  const edges = new Set<string>();
  for (const fi of region) {
    const v = mesh.faces[fi].v;
    for (let i = 0; i < v.length; i++) edges.add(edgeKey(v[i], v[(i + 1) % v.length]));
  }
  // duplicate region vertices, offset along the averaged normal
  const normals = new Map<number, Vec3>();
  for (const fi of region) {
    const n = faceNormal(mesh, mesh.faces[fi]);
    for (const v of mesh.faces[fi].v) normals.set(v, add(normals.get(v) ?? [0, 0, 0], n));
  }
  const dup = new Map<number, number>();
  for (const [v, n] of normals) {
    dup.set(v, mesh.verts.length);
    mesh.verts.push(add(mesh.verts[v], scale(normalize(n), distance)));
  }
  const sides: number[] = [];
  for (const fi of region) {
    const f = mesh.faces[fi];
    const v = f.v;
    for (let i = 0; i < v.length; i++) {
      const a = v[i];
      const b = v[(i + 1) % v.length];
      if (edges.has(edgeKey(b, a))) continue; // inner edge
      sides.push(mesh.faces.length);
      mesh.faces.push({ v: [a, b, dup.get(b)!, dup.get(a)!], uv: [[0, 0], [1, 0], [1, 1], [0, 1]], m: f.m });
    }
    f.v = v.map((x) => dup.get(x)!);
  }
  boxUV(mesh, sides);
}

/** Insets each face individually by `amount` (0..1 toward its center). */
export function insetFaces(mesh: MeshData, faces: number[], amount: number): void {
  const t = Math.min(0.95, Math.max(0.01, amount));
  for (const fi of faces) {
    const f = mesh.faces[fi];
    const c = faceCenter(mesh, f);
    const cuv = centroid(f.uv);
    const inner = f.v.map((vi) => {
      mesh.verts.push(lerp3(mesh.verts[vi], c, t));
      return mesh.verts.length - 1;
    });
    const innerUv = f.uv.map((u) => lerp2(u, cuv, t));
    const n = f.v.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      mesh.faces.push({ v: [f.v[i], f.v[j], inner[j], inner[i]], uv: [f.uv[i], f.uv[j], innerUv[j], innerUv[i]], m: f.m });
    }
    f.v = inner;
    f.uv = innerUv;
  }
}

export function deleteFaces(mesh: MeshData, faces: Iterable<number>): void {
  const del = new Set(faces);
  mesh.faces = mesh.faces.filter((_, i) => !del.has(i));
  removeUnusedVerts(mesh);
}

/** Deletes vertices and every face using them. */
export function deleteVerts(mesh: MeshData, verts: Iterable<number>): void {
  const del = new Set(verts);
  mesh.faces = mesh.faces.filter((f) => !f.v.some((v) => del.has(v)));
  removeUnusedVerts(mesh);
}

export function flipFaces(mesh: MeshData, faces: Iterable<number>): void {
  for (const fi of faces) flipFace(mesh.faces[fi]);
}

/** Merges vertices into their center. Collapsed faces are removed. Returns the new index of the merged vertex. */
export function mergeVerts(mesh: MeshData, verts: number[]): number {
  if (verts.length < 2) return verts[0] ?? -1;
  const target = verts[0];
  mesh.verts[target] = centroid(verts.map((v) => mesh.verts[v]));
  const merged = new Set(verts);
  for (const f of mesh.faces) {
    const nv: number[] = [];
    const nuv: Vec2[] = [];
    f.v.forEach((v, i) => {
      const x = merged.has(v) ? target : v;
      if (nv[nv.length - 1] === x) return;
      nv.push(x);
      nuv.push(f.uv[i]);
    });
    while (nv.length > 1 && nv[0] === nv[nv.length - 1]) (nv.pop(), nuv.pop());
    f.v = nv;
    f.uv = nuv;
  }
  mesh.faces = mesh.faces.filter((f) => new Set(f.v).size >= 3);
  return removeUnusedVerts(mesh)[target];
}

/** Creates a face from vertices in the given order (e.g. tap order). Returns its index. */
export function makeFace(mesh: MeshData, verts: number[], material: string): number {
  if (verts.length < 3) throw new Error('Mindestens 3 Punkte auswählen.');
  mesh.faces.push({ v: [...verts], uv: verts.map(() => [0, 0]), m: material });
  const fi = mesh.faces.length - 1;
  boxUV(mesh, [fi]);
  return fi;
}

/** Splits every selected face into quads/triangles via its center (one subdivision step). */
export function pokeFaces(mesh: MeshData, faces: number[]): void {
  for (const fi of faces) {
    const f = mesh.faces[fi];
    mesh.verts.push(faceCenter(mesh, f));
    const c = mesh.verts.length - 1;
    const cuv = centroid(f.uv);
    const n = f.v.length;
    const tris: Face[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tris.push({ v: [f.v[i], f.v[j], c], uv: [f.uv[i], f.uv[j], cuv], m: f.m });
    }
    mesh.faces[fi] = tris[0];
    mesh.faces.push(...tris.slice(1));
  }
}

/** Fan triangulation (faces are expected to be convex, like everything these tools create). */
export function triangulate(f: Face): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 1; i < f.v.length - 1; i++) out.push([0, i, i + 1]);
  return out;
}

export function meshBounds(mesh: MeshData): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const v of mesh.verts)
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], v[i]);
      max[i] = Math.max(max[i], v[i]);
    }
  return { min, max };
}
