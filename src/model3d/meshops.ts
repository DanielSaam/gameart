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

/* ---------- edges ---------- */
export const edgeKey = (a: number, b: number) => (a < b ? a + ',' + b : b + ',' + a);
export const parseEdge = (k: string): [number, number] => k.split(',').map(Number) as [number, number];

/** Unique polygon edges as keys "a,b" (a < b). */
export function uniqueEdges(mesh: MeshData): string[] {
  const s = new Set<string>();
  for (const f of mesh.faces) for (let i = 0; i < f.v.length; i++) s.add(edgeKey(f.v[i], f.v[(i + 1) % f.v.length]));
  return [...s];
}

/**
 * Splits faces along new midpoints. `split` holds the edges to cut; quads in
 * `cutQuads` are split into two quads between their two cut edges, every other
 * face just gets the midpoints inserted so no holes (T-junctions) appear.
 */
function applyEdgeSplits(mesh: MeshData, split: Set<string>, cutQuads: Set<number>, t = 0.5): void {
  const mids = new Map<string, number>();
  const mid = (a: number, b: number) => {
    const k = edgeKey(a, b);
    let i = mids.get(k);
    if (i === undefined) {
      const [p, q] = a < b ? [a, b] : [b, a];
      mesh.verts.push(lerp3(mesh.verts[p], mesh.verts[q], t));
      i = mesh.verts.length - 1;
      mids.set(k, i);
    }
    return i;
  };
  const uvAt = (f: Face, i: number, j: number): Vec2 => {
    const [p, q] = f.v[i] < f.v[j] ? [i, j] : [j, i];
    return lerp2(f.uv[p], f.uv[q], t);
  };
  const out: Face[] = [];
  mesh.faces.forEach((f, fi) => {
    const n = f.v.length;
    if (cutQuads.has(fi) && n === 4) {
      const c = [0, 1, 2, 3].find((i) => split.has(edgeKey(f.v[i], f.v[(i + 1) % 4])) && split.has(edgeKey(f.v[(i + 2) % 4], f.v[(i + 3) % 4])));
      if (c !== undefined) {
        const [a, b, cc, d] = [0, 1, 2, 3].map((k) => (c + k) % 4);
        const m1 = mid(f.v[a], f.v[b]);
        const m2 = mid(f.v[cc], f.v[d]);
        const u1 = uvAt(f, a, b);
        const u2 = uvAt(f, cc, d);
        out.push({ v: [f.v[a], m1, m2, f.v[d]], uv: [f.uv[a], u1, u2, f.uv[d]], m: f.m });
        out.push({ v: [m1, f.v[b], f.v[cc], m2], uv: [u1, f.uv[b], f.uv[cc], u2], m: f.m });
        return;
      }
    }
    const v: number[] = [];
    const uv: Vec2[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      v.push(f.v[i]);
      uv.push(f.uv[i]);
      if (split.has(edgeKey(f.v[i], f.v[j]))) {
        v.push(mid(f.v[i], f.v[j]));
        uv.push(uvAt(f, i, j));
      }
    }
    out.push({ v, uv, m: f.m });
  });
  mesh.faces = out;
}

/** Inserts a midpoint on each edge. */
export function splitEdges(mesh: MeshData, edges: Iterable<string>): void {
  applyEdgeSplits(mesh, new Set(edges), new Set());
}

/**
 * Loop cut: walks the ring of quads across each given edge (both directions)
 * and cuts all of them in the middle. Returns the new edge keys of the cut.
 */
export function loopCut(mesh: MeshData, edges: Iterable<string>): string[] {
  const byEdge = new Map<string, number[]>();
  mesh.faces.forEach((f, fi) => {
    for (let i = 0; i < f.v.length; i++) {
      const k = edgeKey(f.v[i], f.v[(i + 1) % f.v.length]);
      if (!byEdge.has(k)) byEdge.set(k, []);
      byEdge.get(k)!.push(fi);
    }
  });
  const ring = new Set<string>();
  const quads = new Set<number>();
  const queue = [...edges];
  while (queue.length) {
    const e = queue.pop()!;
    if (ring.has(e)) continue;
    ring.add(e);
    for (const fi of byEdge.get(e) ?? []) {
      const f = mesh.faces[fi];
      if (f.v.length !== 4 || quads.has(fi)) continue;
      const i = [0, 1, 2, 3].find((k) => edgeKey(f.v[k], f.v[(k + 1) % 4]) === e)!;
      quads.add(fi);
      queue.push(edgeKey(f.v[(i + 2) % 4], f.v[(i + 3) % 4]));
    }
  }
  const before = mesh.verts.length;
  applyEdgeSplits(mesh, ring, quads);
  // the new loop = edges between two new vertices
  return uniqueEdges(mesh).filter((k) => parseEdge(k).every((v) => v >= before));
}

/** Clean subdivision of faces: every n-gon becomes n quads (edge midpoints + center). Neighbours get the midpoints too. */
export function subdivideFaces(mesh: MeshData, faces: number[]): number[] {
  const sel = new Set(faces);
  const split = new Set<string>();
  for (const fi of sel) {
    const f = mesh.faces[fi];
    for (let i = 0; i < f.v.length; i++) split.add(edgeKey(f.v[i], f.v[(i + 1) % f.v.length]));
  }
  // first insert midpoints everywhere (selected faces become 2n-gons with alternating corners)
  const centers = new Map<number, { c: Vec3; uv: Vec2 }>();
  for (const fi of sel) centers.set(fi, { c: faceCenter(mesh, mesh.faces[fi]), uv: centroid(mesh.faces[fi].uv) });
  const order = mesh.faces.map((_, i) => i);
  applyEdgeSplits(mesh, split, new Set());
  const out: Face[] = [];
  const created: number[] = [];
  order.forEach((fi) => {
    const f = mesh.faces[fi];
    const cen = centers.get(fi);
    if (!cen) return out.push(f);
    mesh.verts.push(cen.c);
    const c = mesh.verts.length - 1;
    const n = f.v.length; // 2 × original corners, corners at even indices
    for (let i = 0; i < n; i += 2) {
      const prev = (i - 1 + n) % n;
      created.push(out.length);
      out.push({ v: [f.v[i], f.v[i + 1], c, f.v[prev]], uv: [f.uv[i], f.uv[i + 1], cen.uv, f.uv[prev]], m: f.m });
    }
  });
  mesh.faces = out;
  return created;
}

/** One Laplacian smoothing step for the given vertices (default: all). */
export function smoothVerts(mesh: MeshData, verts?: Iterable<number>, strength = 0.5): void {
  const nb = mesh.verts.map(() => new Set<number>());
  for (const f of mesh.faces)
    for (let i = 0; i < f.v.length; i++) {
      const a = f.v[i];
      const b = f.v[(i + 1) % f.v.length];
      nb[a].add(b);
      nb[b].add(a);
    }
  const targets = verts ? [...verts] : [...mesh.verts.keys()];
  const next = targets.map((v) => {
    const ns = [...nb[v]];
    if (!ns.length) return mesh.verts[v];
    return lerp3(mesh.verts[v], centroid(ns.map((n) => mesh.verts[n])), strength);
  });
  targets.forEach((v, i) => (mesh.verts[v] = next[i]));
}

/** Merges vertices closer than `dist`. Returns how many were removed. */
export function weldVerts(mesh: MeshData, dist = 1e-4): number {
  const before = mesh.verts.length;
  const cell = (v: Vec3) => v.map((x) => Math.round(x / dist)).join(',');
  const seen = new Map<string, number>();
  const map = mesh.verts.map((v, i) => {
    const k = cell(v);
    const hit = seen.get(k);
    if (hit !== undefined) return hit;
    seen.set(k, i);
    return i;
  });
  remapVerts(mesh, map);
  return before - mesh.verts.length;
}

/** Keeps the +X half and mirrors it to −X (like Blender's Symmetrize). */
export function symmetrizeX(mesh: MeshData, eps = 1e-4): void {
  mesh.faces = mesh.faces.filter((f) => faceCenter(mesh, f)[0] > -eps);
  removeUnusedVerts(mesh);
  const mirror = mesh.verts.map((v, i) => {
    if (Math.abs(v[0]) < eps) {
      v[0] = 0;
      return i;
    }
    mesh.verts.push([-v[0], v[1], v[2]]);
    return mesh.verts.length - 1;
  });
  const copies = mesh.faces
    .filter((f) => !f.v.every((v) => Math.abs(mesh.verts[v][0]) < eps)) // faces lying on the mirror plane would duplicate
    .map((f) => ({ v: f.v.map((v) => mirror[v]).reverse(), uv: f.uv.map((u) => [u[0], u[1]] as Vec2).reverse(), m: f.m }));
  mesh.faces.push(...copies);
}

/** Replaces vertex indices via map, drops collapsed corners/faces and unused vertices. */
function remapVerts(mesh: MeshData, map: number[]): void {
  for (const f of mesh.faces) {
    const v: number[] = [];
    const uv: Vec2[] = [];
    f.v.forEach((x, i) => {
      const m = map[x];
      if (v[v.length - 1] === m) return;
      v.push(m);
      uv.push(f.uv[i]);
    });
    while (v.length > 1 && v[0] === v[v.length - 1]) (v.pop(), uv.pop());
    f.v = v;
    f.uv = uv;
  }
  mesh.faces = mesh.faces.filter((f) => new Set(f.v).size >= 3);
  removeUnusedVerts(mesh);
}

/** Collapses every edge (and chains of edges) into its center point. */
export function collapseEdges(mesh: MeshData, edges: Iterable<string>): void {
  const parent = mesh.verts.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const k of edges) {
    const [a, b] = parseEdge(k);
    parent[find(a)] = find(b);
  }
  const groups = new Map<number, number[]>();
  mesh.verts.forEach((_, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  });
  for (const [r, g] of groups) if (g.length > 1) mesh.verts[r] = centroid(g.map((i) => mesh.verts[i]));
  remapVerts(mesh, mesh.verts.map((_, i) => find(i)));
}

/** Gives open faces a thickness: a flipped back side stays in place, the faces are extruded by `thickness`. */
export function solidify(mesh: MeshData, thickness: number): void {
  const faces = [...mesh.faces.keys()];
  const backs = mesh.faces.map((f) => ({ v: [...f.v].reverse(), uv: [...f.uv].reverse(), m: f.m }));
  extrudeFaces(mesh, faces, thickness);
  mesh.faces.push(...backs);
}
