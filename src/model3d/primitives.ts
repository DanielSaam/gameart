import { boxUV, dot, faceNormal, normalize, orientOutward } from './meshops';
import type { Face, MeshData, Vec2, Vec3 } from './model';

export type PrimitiveKind = 'cube' | 'plane' | 'cylinder' | 'cone' | 'sphere' | 'wedge' | 'icosphere' | 'torus' | 'pipe' | 'stairs' | 'pyramid' | 'capsule' | 'dome';

export const PRIMITIVES: { kind: PrimitiveKind; label: string; options?: { label: string; min: number; max: number; value: number } }[] = [
  { kind: 'cube', label: 'Würfel' },
  { kind: 'plane', label: 'Fläche' },
  { kind: 'cylinder', label: 'Zylinder', options: { label: 'Segmente', min: 3, max: 32, value: 8 } },
  { kind: 'cone', label: 'Kegel', options: { label: 'Segmente', min: 3, max: 32, value: 8 } },
  { kind: 'sphere', label: 'Kugel', options: { label: 'Segmente', min: 4, max: 24, value: 8 } },
  { kind: 'wedge', label: 'Keil / Rampe' },
  { kind: 'icosphere', label: 'Ico-Kugel', options: { label: 'Unterteilungen', min: 0, max: 3, value: 1 } },
  { kind: 'torus', label: 'Ring (Torus)', options: { label: 'Segmente', min: 3, max: 32, value: 12 } },
  { kind: 'pipe', label: 'Rohr', options: { label: 'Segmente', min: 3, max: 32, value: 8 } },
  { kind: 'stairs', label: 'Treppe', options: { label: 'Stufen', min: 2, max: 16, value: 4 } },
  { kind: 'pyramid', label: 'Pyramide' },
  { kind: 'capsule', label: 'Kapsel', options: { label: 'Segmente', min: 4, max: 24, value: 8 } },
  { kind: 'dome', label: 'Kuppel', options: { label: 'Segmente', min: 4, max: 24, value: 8 } },
];

const face = (v: number[], m: string, uv: Vec2[] = v.map(() => [0, 0])): Face => ({ v, uv, m });

/**
 * All primitives are 1 unit (= 1 m in Godot) big and centered on the origin.
 * `segments` is used by round shapes.
 */
export function createPrimitive(kind: PrimitiveKind, material: string, segments?: number): MeshData {
  const opt = PRIMITIVES.find((p) => p.kind === kind)?.options;
  const value = Math.round(segments ?? opt?.value ?? 8);
  const n = Math.max(3, value);
  const ring = (y: number, r = 0.5): Vec3[] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, y, -Math.sin((i / n) * Math.PI * 2) * r]);
  let mesh: MeshData;
  switch (kind) {
    case 'cube': {
      const verts: Vec3[] = [];
      for (let i = 0; i < 8; i++) verts.push([i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5]);
      const quads = [[1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4], [4, 5, 7, 6], [0, 2, 3, 1]];
      mesh = { verts, faces: quads.map((q) => face(q, material)) };
      orientOutward(mesh);
      boxUV(mesh);
      return mesh;
    }
    case 'plane': {
      mesh = { verts: [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5]], faces: [face([0, 1, 2, 3], material)] };
      boxUV(mesh);
      return mesh;
    }
    case 'wedge': {
      // ramp rising toward -Z
      const verts: Vec3[] = [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]];
      mesh = { verts, faces: [face([0, 3, 2, 1], material), face([3, 4, 5, 2], material), face([0, 1, 5, 4], material), face([0, 4, 3], material), face([1, 2, 5], material)] };
      boxUV(mesh);
      return mesh;
    }
    case 'cylinder': {
      const verts = [...ring(-0.5), ...ring(0.5)];
      const faces: Face[] = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        faces.push(face([i, j, n + j, n + i], material, [[i / n, 0], [(i + 1) / n, 0], [(i + 1) / n, 1], [i / n, 1]]));
      }
      faces.push(face([...Array(n).keys()], material), face([...Array(n).keys()].map((i) => n + i), material));
      mesh = { verts, faces };
      orientOutward(mesh);
      boxUV(mesh, [n, n + 1]);
      return mesh;
    }
    case 'cone': {
      const verts: Vec3[] = [...ring(-0.5), [0, 0.5, 0]];
      const faces: Face[] = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        faces.push(face([i, j, n], material, [[i / n, 0], [(i + 1) / n, 0], [(i + 0.5) / n, 1]]));
      }
      faces.push(face([...Array(n).keys()], material));
      mesh = { verts, faces };
      orientOutward(mesh);
      boxUV(mesh, [n]);
      return mesh;
    }
    case 'icosphere':
      return icosphere(material, Math.min(3, Math.max(0, value)));
    case 'torus':
      return torus(material, n, Math.max(3, Math.round(n / 2)));
    case 'pipe':
      return pipe(material, n);
    case 'stairs':
      return stairs(material, Math.min(16, Math.max(2, value)));
    case 'pyramid': {
      const r = Math.SQRT1_2;
      const verts: Vec3[] = [...[0, 1, 2, 3].map((i) => [Math.cos(((i + 0.5) * Math.PI) / 2) * r, -0.5, -Math.sin(((i + 0.5) * Math.PI) / 2) * r] as Vec3), [0, 0.5, 0]];
      mesh = { verts, faces: [face([0, 1, 4], material), face([1, 2, 4], material), face([2, 3, 4], material), face([3, 0, 4], material), face([0, 1, 2, 3], material)] };
      orientOutward(mesh);
      boxUV(mesh);
      return mesh;
    }
    case 'capsule': {
      const k = Math.max(2, Math.round(n / 4));
      const prof: [number, number][] = [];
      for (let i = 0; i <= k; i++) {
        const a = (i / k) * (Math.PI / 2);
        prof.push([Math.sin(a) * 0.25, -0.25 - Math.cos(a) * 0.25]);
      }
      for (let i = 0; i <= k; i++) {
        const a = (i / k) * (Math.PI / 2);
        prof.push([Math.cos(a) * 0.25, 0.25 + Math.sin(a) * 0.25]);
      }
      return lathe(material, prof, n);
    }
    case 'dome': {
      const k = Math.max(2, Math.round(n / 4));
      const prof: [number, number][] = [];
      for (let i = 0; i <= k; i++) {
        const a = (i / k) * (Math.PI / 2);
        prof.push([Math.cos(a) * 0.5, -0.25 + Math.sin(a) * 0.5]);
      }
      return lathe(material, prof, n);
    }
    case 'sphere': {
      const rings = Math.max(2, Math.round(n * 0.75));
      const verts: Vec3[] = [[0, -0.5, 0]];
      for (let r = 1; r < rings; r++) {
        const phi = (r / rings) * Math.PI;
        verts.push(...ring(-Math.cos(phi) * 0.5, Math.sin(phi) * 0.5));
      }
      verts.push([0, 0.5, 0]);
      const top = verts.length - 1;
      const at = (r: number, i: number) => 1 + (r - 1) * n + (i % n);
      const faces: Face[] = [];
      for (let i = 0; i < n; i++) {
        const u0 = i / n;
        const u1 = (i + 1) / n;
        faces.push(face([0, at(1, i + 1), at(1, i)], material, [[(u0 + u1) / 2, 0], [u1, 1 / rings], [u0, 1 / rings]]));
        for (let r = 1; r < rings - 1; r++)
          faces.push(face([at(r, i), at(r, i + 1), at(r + 1, i + 1), at(r + 1, i)], material, [[u0, r / rings], [u1, r / rings], [u1, (r + 1) / rings], [u0, (r + 1) / rings]]));
        faces.push(face([at(rings - 1, i), at(rings - 1, i + 1), top], material, [[u0, (rings - 1) / rings], [u1, (rings - 1) / rings], [(u0 + u1) / 2, 1]]));
      }
      mesh = { verts, faces };
      orientOutward(mesh);
      return mesh;
    }
  }
}

/** Sets a face's winding so that its normal points along `dir`. */
function orientTo(mesh: MeshData, fi: number, dir: Vec3): void {
  const f = mesh.faces[fi];
  if (dot(faceNormal(mesh, f), dir) < 0) {
    f.v.reverse();
    f.uv.reverse();
  }
}

/**
 * Revolves a profile of [radius, y] points (bottom to top) around the Y axis.
 * A radius of 0 makes a pole, otherwise the end gets a flat cap.
 */
export function lathe(material: string, profile: [number, number][], n: number): MeshData {
  const verts: Vec3[] = [];
  const rows: number[][] = profile.map(([r, y]) => {
    if (r < 1e-9) {
      verts.push([0, y, 0]);
      return Array(n).fill(verts.length - 1);
    }
    return Array.from({ length: n }, (_, i) => {
      verts.push([Math.cos((i / n) * Math.PI * 2) * r, y, -Math.sin((i / n) * Math.PI * 2) * r]);
      return verts.length - 1;
    });
  });
  const faces: Face[] = [];
  for (let k = 0; k < rows.length - 1; k++)
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ids = [rows[k][i], rows[k][j], rows[k + 1][j], rows[k + 1][i]];
      const uv: Vec2[] = [[i / n, k / (rows.length - 1)], [(i + 1) / n, k / (rows.length - 1)], [(i + 1) / n, (k + 1) / (rows.length - 1)], [i / n, (k + 1) / (rows.length - 1)]];
      // drop the duplicated pole corner (quad → triangle)
      const keep = ids.map((v, c) => ids.indexOf(v) === c);
      faces.push(face(ids.filter((_, c) => keep[c]), material, uv.filter((_, c) => keep[c])));
    }
  const capFaces: number[] = [];
  if (profile[0][0] > 1e-9) (capFaces.push(faces.length), faces.push(face([...rows[0]], material)));
  const last = rows.length - 1;
  if (profile[last][0] > 1e-9) (capFaces.push(faces.length), faces.push(face([...rows[last]], material)));
  const mesh = { verts, faces };
  orientOutward(mesh);
  boxUV(mesh, capFaces);
  return mesh;
}

function icosphere(material: string, levels: number): MeshData {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts: Vec3[] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((v) => normalize(v as Vec3));
  let tris = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  for (let l = 0; l < levels; l++) {
    const cache = new Map<string, number>();
    const mid = (a: number, b: number) => {
      const k = a < b ? a + ',' + b : b + ',' + a;
      let i = cache.get(k);
      if (i === undefined) {
        verts.push(normalize([(verts[a][0] + verts[b][0]) / 2, (verts[a][1] + verts[b][1]) / 2, (verts[a][2] + verts[b][2]) / 2]));
        i = verts.length - 1;
        cache.set(k, i);
      }
      return i;
    };
    tris = tris.flatMap(([a, b, c]) => {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
    });
  }
  verts = verts.map((v) => [v[0] * 0.5, v[1] * 0.5, v[2] * 0.5]);
  const mesh: MeshData = { verts, faces: tris.map((tri) => face(tri, material)) };
  orientOutward(mesh);
  boxUV(mesh);
  return mesh;
}

function torus(material: string, n: number, m: number): MeshData {
  const R = 0.375;
  const r = 0.125;
  const verts: Vec3[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const a = (i / n) * Math.PI * 2;
      const b = (j / m) * Math.PI * 2;
      const d = R + Math.cos(b) * r;
      verts.push([Math.cos(a) * d, Math.sin(b) * r, -Math.sin(a) * d]);
    }
  const at = (i: number, j: number) => (i % n) * m + (j % m);
  const faces: Face[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++)
      faces.push(face([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], material, [[i / n, j / m], [(i + 1) / n, j / m], [(i + 1) / n, (j + 1) / m], [i / n, (j + 1) / m]]));
  const mesh = { verts, faces };
  // outward = away from the tube center line
  faces.forEach((f, fi) => {
    const c = f.v.reduce<Vec3>((s, v) => [s[0] + verts[v][0] / 4, s[1] + verts[v][1] / 4, s[2] + verts[v][2] / 4], [0, 0, 0]);
    const l = Math.hypot(c[0], c[2]) || 1;
    orientTo(mesh, fi, [c[0] - (c[0] / l) * R, c[1], c[2] - (c[2] / l) * R]);
  });
  return mesh;
}

function pipe(material: string, n: number): MeshData {
  const ring = (y: number, r: number): Vec3[] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, y, -Math.sin((i / n) * Math.PI * 2) * r]);
  const verts = [...ring(-0.5, 0.5), ...ring(0.5, 0.5), ...ring(-0.5, 0.3), ...ring(0.5, 0.3)];
  const [ob, ot, ib, it] = [0, n, 2 * n, 3 * n];
  const faces: Face[] = [];
  const dirs: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const mid = (i + 0.5) / n * Math.PI * 2;
    const radial: Vec3 = [Math.cos(mid), 0, -Math.sin(mid)];
    const uv: Vec2[] = [[i / n, 0], [(i + 1) / n, 0], [(i + 1) / n, 1], [i / n, 1]];
    faces.push(face([ob + i, ob + j, ot + j, ot + i], material, uv), face([ib + i, ib + j, it + j, it + i], material, uv));
    dirs.push(radial, [-radial[0], 0, -radial[2]]);
    faces.push(face([ot + i, ot + j, it + j, it + i], material), face([ob + i, ob + j, ib + j, ib + i], material));
    dirs.push([0, 1, 0], [0, -1, 0]);
  }
  const mesh = { verts, faces };
  dirs.forEach((d, fi) => orientTo(mesh, fi, d));
  boxUV(mesh, faces.flatMap((_, i) => (i % 4 >= 2 ? [i] : [])));
  return mesh;
}

/** Stairs rising toward −Z, 1×1×1 m. Sides are made of one convex polygon per step. */
function stairs(material: string, k: number): MeshData {
  const verts: Vec3[] = [];
  const faces: Face[] = [];
  const dirs: Vec3[] = [];
  const add = (v: Vec3) => (verts.push(v), verts.length - 1);
  const z = (i: number) => 0.5 - i / k;
  const top = (i: number) => -0.5 + (i + 1) / k;
  // per side: ground points g[i] at z(i), and for each step i the low (prev height) and high corners
  const side = (x: number) => {
    const g = Array.from({ length: k + 1 }, (_, i) => add([x, -0.5, z(i)]));
    const lo: number[] = []; // at z(i), height top(i-1) (step i's front lower corner = previous tread)
    const hiF: number[] = []; // at z(i), height top(i)
    const hiB: number[] = []; // at z(i+1), height top(i)
    for (let i = 0; i < k; i++) {
      lo.push(i === 0 ? g[0] : hiB[i - 1]);
      hiF.push(add([x, top(i), z(i)]));
      hiB.push(add([x, top(i), z(i + 1)]));
    }
    return { g, lo, hiF, hiB };
  };
  const L = side(-0.5);
  const R = side(0.5);
  for (const [S, dir] of [[L, [-1, 0, 0]], [R, [1, 0, 0]]] as const) {
    for (let i = 0; i < k; i++) {
      const poly = [S.g[i], S.g[i + 1], S.hiB[i], S.hiF[i]];
      if (i > 0) poly.push(S.lo[i]);
      faces.push(face(poly, material));
      dirs.push(dir as unknown as Vec3);
    }
  }
  for (let i = 0; i < k; i++) {
    // riser (front of step i) and tread (top of step i)
    faces.push(face([L.lo[i], R.lo[i], R.hiF[i], L.hiF[i]], material));
    dirs.push([0, 0, 1]);
    faces.push(face([L.hiF[i], R.hiF[i], R.hiB[i], L.hiB[i]], material));
    dirs.push([0, 1, 0]);
  }
  // back wall and bottom
  faces.push(face([L.g[k], R.g[k], R.hiB[k - 1], L.hiB[k - 1]], material));
  dirs.push([0, 0, -1]);
  faces.push(face([...L.g, ...[...R.g].reverse()], material)); // collinear points keep the mesh closed
  dirs.push([0, -1, 0]);
  const mesh = { verts, faces };
  dirs.forEach((d, fi) => orientTo(mesh, fi, d));
  boxUV(mesh);
  return mesh;
}
