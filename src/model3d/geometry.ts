import { BufferGeometry, Float32BufferAttribute } from 'three';
import { faceNormal, triangulate } from './meshops';
import type { MeshData } from './model';

export interface BuiltGeometry {
  geometry: BufferGeometry;
  /** Material ids in group order (group i uses materialIds[i]). */
  materialIds: string[];
  /** Triangle index → face index (for picking). */
  triToFace: number[];
}

/**
 * Flat-shaded, non-indexed geometry: every face gets its own vertices with
 * the face normal, which is the low-poly look and imports as-is into Godot.
 * Triangles are grouped by material so one mesh can have several surfaces.
 */
export function buildGeometry(mesh: MeshData): BuiltGeometry {
  const byMat = new Map<string, number[]>();
  mesh.faces.forEach((f, i) => {
    if (f.v.length < 3) return;
    if (!byMat.has(f.m)) byMat.set(f.m, []);
    byMat.get(f.m)!.push(i);
  });
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const triToFace: number[] = [];
  const geometry = new BufferGeometry();
  const materialIds: string[] = [];
  let start = 0;
  for (const [mat, faces] of byMat) {
    for (const fi of faces) {
      const f = mesh.faces[fi];
      const n = faceNormal(mesh, f);
      for (const tri of triangulate(f)) {
        for (const c of tri) {
          pos.push(...mesh.verts[f.v[c]]);
          nor.push(...n);
          // glTF/three: v=0 is the bottom of the image with flipY textures
          uv.push(f.uv[c][0], f.uv[c][1]);
        }
        triToFace.push(fi);
      }
    }
    const count = triToFace.length * 3 - start;
    geometry.addGroup(start, count, materialIds.length);
    materialIds.push(mat);
    start += count;
  }
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return { geometry, materialIds, triToFace };
}

/** Unique edges of the polygons (not the triangulation) as line segment positions. */
export function edgePositions(mesh: MeshData): Float32Array {
  const seen = new Set<string>();
  const out: number[] = [];
  for (const f of mesh.faces)
    for (let i = 0; i < f.v.length; i++) {
      const a = f.v[i];
      const b = f.v[(i + 1) % f.v.length];
      const k = a < b ? a + ',' + b : b + ',' + a;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(...mesh.verts[a], ...mesh.verts[b]);
    }
  return new Float32Array(out);
}
