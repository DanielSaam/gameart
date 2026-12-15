import { describe, expect, it } from 'vitest';
import { deleteFaces, dot, extrudeFaces, faceCenter, faceNormal, insetFaces, makeFace, mergeVerts, pokeFaces } from './meshops';
import type { MeshData } from './model';
import { createPrimitive, PRIMITIVES } from './primitives';

/** Every directed edge must appear exactly once and its reverse exactly once (closed, consistently oriented). */
function isClosedManifold(mesh: MeshData): boolean {
  const edges = new Map<string, number>();
  for (const f of mesh.faces)
    for (let i = 0; i < f.v.length; i++) {
      const k = f.v[i] + ',' + f.v[(i + 1) % f.v.length];
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  for (const [k, c] of edges) {
    const [a, b] = k.split(',');
    if (c !== 1 || edges.get(b + ',' + a) !== 1) return false;
  }
  return true;
}

function volume(mesh: MeshData): number {
  // divergence theorem over fan triangles
  let v = 0;
  for (const f of mesh.faces)
    for (let i = 1; i < f.v.length - 1; i++) {
      const [a, b, c] = [mesh.verts[f.v[0]], mesh.verts[f.v[i]], mesh.verts[f.v[i + 1]]];
      v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
  return v;
}

describe('primitives', () => {
  for (const p of PRIMITIVES) {
    it(`${p.kind} is well formed`, () => {
      const m = createPrimitive(p.kind, 'm', 8);
      for (const f of m.faces) {
        expect(f.v.length).toBeGreaterThanOrEqual(3);
        expect(f.uv.length).toBe(f.v.length);
        for (const v of f.v) expect(m.verts[v]).toBeDefined();
      }
      if (p.kind !== 'plane') {
        expect(isClosedManifold(m)).toBe(true);
        expect(volume(m)).toBeGreaterThan(0); // outward facing
      }
    });
  }

  it('cube has unit volume and outward normals', () => {
    const m = createPrimitive('cube', 'm');
    expect(volume(m)).toBeCloseTo(1);
    for (const f of m.faces) expect(dot(faceNormal(m, f), faceCenter(m, f))).toBeGreaterThan(0);
  });
});

describe('mesh operations', () => {
  it('extrudes the top of a cube into a closed taller box', () => {
    const m = createPrimitive('cube', 'm');
    const top = m.faces.findIndex((f) => faceNormal(m, f)[1] > 0.9);
    extrudeFaces(m, [top], 1);
    expect(m.faces.length).toBe(10);
    expect(m.verts.length).toBe(12);
    expect(isClosedManifold(m)).toBe(true);
    expect(volume(m)).toBeCloseTo(2);
    expect(faceCenter(m, m.faces[top])[1]).toBeCloseTo(1.5);
  });

  it('extrudes a region of two faces as one block', () => {
    const m = createPrimitive('cube', 'm');
    extrudeFaces(m, [0, 1], 0.5);
    expect(isClosedManifold(m)).toBe(true);
  });

  it('extrudes an open plane into a box without bottom', () => {
    const m = createPrimitive('plane', 'm');
    extrudeFaces(m, [0], 1);
    expect(m.faces.length).toBe(5);
  });

  it('insets a face and keeps the mesh closed', () => {
    const m = createPrimitive('cube', 'm');
    insetFaces(m, [0], 0.25);
    expect(m.faces.length).toBe(10);
    expect(isClosedManifold(m)).toBe(true);
    expect(volume(m)).toBeCloseTo(1);
  });

  it('pokes faces into triangles', () => {
    const m = createPrimitive('cube', 'm');
    pokeFaces(m, [0]);
    expect(m.faces.length).toBe(9);
    expect(isClosedManifold(m)).toBe(true);
  });

  it('merges vertices and removes collapsed faces', () => {
    const m = createPrimitive('cube', 'm');
    const top = m.faces.findIndex((f) => faceNormal(m, f)[1] > 0.9);
    mergeVerts(m, [...m.faces[top].v]);
    expect(m.verts.length).toBe(5); // a pyramid
    expect(m.faces.length).toBe(5);
    expect(isClosedManifold(m)).toBe(true);
  });

  it('deletes faces and orphaned vertices, then fills a face again', () => {
    const m = createPrimitive('plane', 'm');
    deleteFaces(m, [0]);
    expect(m.verts.length).toBe(0);
    const c = createPrimitive('cube', 'm');
    const removed = c.faces[0];
    deleteFaces(c, [0]);
    expect(c.verts.length).toBe(8);
    makeFace(c, removed.v, 'm');
    expect(isClosedManifold(c)).toBe(true);
  });
});
