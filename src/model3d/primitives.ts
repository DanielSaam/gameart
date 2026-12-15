import { boxUV, orientOutward } from './meshops';
import type { Face, MeshData, Vec2, Vec3 } from './model';

export type PrimitiveKind = 'cube' | 'plane' | 'cylinder' | 'cone' | 'sphere' | 'wedge';

export const PRIMITIVES: { kind: PrimitiveKind; label: string; options?: { label: string; min: number; max: number; value: number } }[] = [
  { kind: 'cube', label: 'Würfel' },
  { kind: 'plane', label: 'Fläche' },
  { kind: 'cylinder', label: 'Zylinder', options: { label: 'Segmente', min: 3, max: 32, value: 8 } },
  { kind: 'cone', label: 'Kegel', options: { label: 'Segmente', min: 3, max: 32, value: 8 } },
  { kind: 'sphere', label: 'Kugel', options: { label: 'Segmente', min: 4, max: 24, value: 8 } },
  { kind: 'wedge', label: 'Keil / Rampe' },
];

const face = (v: number[], m: string, uv: Vec2[] = v.map(() => [0, 0])): Face => ({ v, uv, m });

/**
 * All primitives are 1 unit (= 1 m in Godot) big and centered on the origin.
 * `segments` is used by round shapes.
 */
export function createPrimitive(kind: PrimitiveKind, material: string, segments = 8): MeshData {
  const n = Math.max(3, Math.round(segments));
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
