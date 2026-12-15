import { Group, Mesh, MeshStandardMaterial, Scene, Texture } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { safeName } from '../pixel/export';
import { buildGeometry } from './geometry';
import { loadImage, pixelTexture, threeMaterial } from './materials';
import type { ModelDoc } from './model';

/** Godot 4 import hints, appended to node names. */
export type CollisionHint = '' | '-col' | '-convcol' | '-colonly';

export const COLLISION_HINTS: { value: CollisionHint; label: string }[] = [
  { value: '', label: 'Keine' },
  { value: '-col', label: 'Mesh + exakte Kollision (-col)' },
  { value: '-convcol', label: 'Mesh + konvexe Kollision (-convcol)' },
  { value: '-colonly', label: 'Nur Kollision (-colonly)' },
];

/** Builds a clean Three.js scene (no helpers) for export. */
export async function buildExportScene(doc: ModelDoc, opts: { collision?: CollisionHint } = {}): Promise<Scene> {
  const textures = new Map<string, Texture>();
  await Promise.all(
    doc.materials.map(async (m) => {
      if (m.texture && !textures.has(m.texture.png)) textures.set(m.texture.png, pixelTexture(await loadImage(m.texture.png)));
    }),
  );
  const mats = new Map<string, MeshStandardMaterial>(doc.materials.map((m) => [m.id, threeMaterial(m, m.texture ? textures.get(m.texture.png)! : null)]));
  const scene = new Scene();
  const root = new Group();
  root.name = safeName(doc.name);
  scene.add(root);
  const used = new Set<string>();
  for (const o of doc.objects) {
    if (!o.visible || !o.mesh.faces.length) continue;
    const { geometry, materialIds } = buildGeometry(o.mesh);
    const mesh = new Mesh(geometry, materialIds.map((id) => mats.get(id)!));
    let name = safeName(o.name);
    for (let i = 2; used.has(name); i++) name = `${safeName(o.name)}_${i}`;
    used.add(name);
    mesh.name = name + (opts.collision ?? '');
    mesh.position.set(...o.position);
    mesh.rotation.set(...o.rotation);
    mesh.scale.set(...o.scale);
    root.add(mesh);
  }
  return scene;
}

/** Binary glTF (.glb) which Godot 4 imports natively. */
export async function exportGlb(doc: ModelDoc, opts: { collision?: CollisionHint } = {}): Promise<Blob> {
  const scene = await buildExportScene(doc, opts);
  if (!scene.children[0].children.length) throw new Error('Keine sichtbaren Objekte zum Exportieren.');
  const result = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true });
  return new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
}
