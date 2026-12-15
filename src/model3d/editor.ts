import { uid } from '../shared/ids';
import * as ops from './meshops';
import { cloneMesh, createMaterial, createObject, DEFAULT_COLORS, type Material3D, type MeshData, type ModelDoc, type ModelObject, type Vec3 } from './model';
import { createPrimitive, PRIMITIVES, type PrimitiveKind } from './primitives';

export type Mode = 'object' | 'vertex' | 'edge' | 'face';
export type GizmoMode = 'translate' | 'rotate' | 'scale';
/** geometry = meshes/transforms changed, structure = objects/materials list, selection, settings = UI toggles */
/** preview = live update during a drag (not saved, no history entry yet) */
export type ChangeKind = 'geometry' | 'structure' | 'selection' | 'settings' | 'preview';

const HISTORY_LIMIT = 60;

/**
 * Document + selection state of the 3D modeler, free of Three.js so it can be
 * unit tested. Every mutation goes through change() which records undo history.
 */
export class ModelEditor extends EventTarget {
  doc: ModelDoc;
  mode: Mode = 'object';
  gizmo: GizmoMode = 'translate';
  snap = true;
  /** Taps add to / remove from the selection instead of replacing it. */
  multi = false;
  selectedId: string | null = null;
  /** In vertex mode: tap order matters for "Fläche füllen". */
  selVerts: number[] = [];
  selFaces = new Set<number>();
  /** Edge keys "a,b" (a < b). */
  selEdges = new Set<string>();
  materialId: string;

  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private pending: string | null = null;

  constructor(doc: ModelDoc) {
    super();
    this.doc = doc;
    this.materialId = doc.materials[0].id;
    this.selectedId = doc.objects[0]?.id ?? null;
  }

  emit(kind: ChangeKind): void {
    this.dispatchEvent(new CustomEvent<ChangeKind>('change', { detail: kind }));
  }
  notice(msg: string): void {
    this.dispatchEvent(new CustomEvent<string>('notice', { detail: msg }));
  }

  get selected(): ModelObject | undefined {
    return this.doc.objects.find((o) => o.id === this.selectedId);
  }
  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }
  get snapStep() {
    return { move: 0.125, rotate: Math.PI / 12, scale: 0.125 };
  }

  /* ---------- history ---------- */
  private snapshot(): string {
    return JSON.stringify(this.doc);
  }
  private push(state: string) {
    this.undoStack.push(state);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  /** Runs a mutation with undo support. */
  change(fn: () => void, kind: ChangeKind = 'geometry'): void {
    const before = this.snapshot();
    try {
      fn();
    } catch (e) {
      this.doc = JSON.parse(before);
      this.notice((e as Error).message);
      return;
    }
    this.push(before);
    this.emit(kind);
  }
  /** For interactive drags: beginChange() on press, endChange() on release. */
  beginChange(): void {
    this.pending = this.snapshot();
  }
  endChange(): void {
    if (this.pending === null) return;
    if (this.pending !== this.snapshot()) this.push(this.pending);
    this.pending = null;
    this.emit('geometry');
  }
  undo(): void {
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(this.snapshot());
    this.restore(s);
  }
  redo(): void {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(this.snapshot());
    this.restore(s);
  }
  private restore(s: string) {
    this.doc = JSON.parse(s);
    if (!this.selected) this.selectedId = null;
    if (!this.doc.materials.some((m) => m.id === this.materialId)) this.materialId = this.doc.materials[0].id;
    this.validateSelection();
    this.emit('structure');
  }

  load(doc: ModelDoc): void {
    this.doc = doc;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.selectedId = doc.objects[0]?.id ?? null;
    this.materialId = doc.materials[0].id;
    this.mode = 'object';
    this.clearSelection(false);
    this.emit('structure');
  }

  rename(name: string): void {
    this.change(() => (this.doc.name = name), 'structure');
  }

  /* ---------- selection ---------- */
  private validateSelection() {
    const o = this.selected;
    if (!o) {
      this.selVerts = [];
      this.selFaces.clear();
      if (this.mode !== 'object') this.mode = 'object';
      return;
    }
    this.selVerts = this.selVerts.filter((v) => v < o.mesh.verts.length);
    for (const f of this.selFaces) if (f >= o.mesh.faces.length) this.selFaces.delete(f);
    for (const e of this.selEdges) if (ops.parseEdge(e).some((v) => v >= o.mesh.verts.length)) this.selEdges.delete(e);
  }

  clearSelection(emit = true): void {
    this.selVerts = [];
    this.selFaces.clear();
    this.selEdges.clear();
    if (emit) this.emit('selection');
  }

  setMode(mode: Mode): void {
    if (mode !== 'object' && !this.selected) {
      this.notice('Erst ein Objekt auswählen.');
      return;
    }
    // carry the selection over between the edit modes (via the selected vertices)
    const o = this.selected;
    const vs = this.mode === 'object' ? new Set<number>() : this.selectedVerts();
    this.clearSelection(false);
    if (o && vs.size && mode !== 'object') {
      if (mode === 'vertex') this.selVerts = [...vs];
      else if (mode === 'edge') this.selEdges = new Set(ops.uniqueEdges(o.mesh).filter((k) => ops.parseEdge(k).every((v) => vs.has(v))));
      else this.selFaces = new Set(o.mesh.faces.flatMap((f, i) => (f.v.every((v) => vs.has(v)) ? [i] : [])));
    }
    this.mode = mode;
    this.emit('settings');
  }

  selectObject(id: string | null): void {
    if (id === this.selectedId) return;
    this.selectedId = id;
    this.clearSelection(false);
    if (!id) this.mode = 'object';
    this.emit('selection');
  }

  tapVertex(v: number | null): void {
    if (v === null) {
      if (!this.multi) this.clearSelection();
      return;
    }
    const i = this.selVerts.indexOf(v);
    if (this.multi) {
      if (i >= 0) this.selVerts.splice(i, 1);
      else this.selVerts.push(v);
    } else this.selVerts = i >= 0 && this.selVerts.length === 1 ? [] : [v];
    this.emit('selection');
  }

  tapEdge(e: string | null): void {
    if (e === null) {
      if (!this.multi) this.clearSelection();
      return;
    }
    if (this.multi) {
      if (this.selEdges.has(e)) this.selEdges.delete(e);
      else this.selEdges.add(e);
    } else this.selEdges = this.selEdges.has(e) && this.selEdges.size === 1 ? new Set() : new Set([e]);
    this.emit('selection');
  }

  tapFace(f: number | null): void {
    if (f === null) {
      if (!this.multi) this.clearSelection();
      return;
    }
    if (this.multi) {
      if (this.selFaces.has(f)) this.selFaces.delete(f);
      else this.selFaces.add(f);
    } else this.selFaces = this.selFaces.has(f) && this.selFaces.size === 1 ? new Set() : new Set([f]);
    this.emit('selection');
  }

  selectAll(): void {
    const o = this.selected;
    if (!o) return;
    if (this.mode === 'vertex') this.selVerts = this.selVerts.length === o.mesh.verts.length ? [] : [...o.mesh.verts.keys()];
    else if (this.mode === 'face') this.selFaces = this.selFaces.size === o.mesh.faces.length ? new Set() : new Set(o.mesh.faces.keys());
    else if (this.mode === 'edge') {
      const all = ops.uniqueEdges(o.mesh);
      this.selEdges = this.selEdges.size === all.length ? new Set() : new Set(all);
    }
    this.emit('selection');
  }

  /** Vertices affected by a transform in the current edit mode. */
  selectedVerts(): Set<number> {
    const o = this.selected;
    if (!o) return new Set();
    if (this.mode === 'face') return ops.facesToVerts(o.mesh, this.selFaces);
    if (this.mode === 'edge') return new Set([...this.selEdges].flatMap(ops.parseEdge));
    return new Set(this.selVerts);
  }

  hasEditSelection(): boolean {
    if (this.mode === 'edge') return this.selEdges.size > 0;
    return this.mode === 'face' ? this.selFaces.size > 0 : this.selVerts.length > 0;
  }

  /* ---------- objects ---------- */
  addPrimitive(kind: PrimitiveKind, segments?: number): void {
    const label = PRIMITIVES.find((p) => p.kind === kind)?.label ?? kind;
    const mesh = createPrimitive(kind, this.materialId, segments);
    const { min } = ops.meshBounds(mesh);
    const count = this.doc.objects.filter((o) => o.name.startsWith(label)).length;
    const obj = createObject(count ? `${label} ${count + 1}` : label, mesh, [0, kind === 'plane' ? 0 : -min[1], 0]);
    this.change(() => {
      this.doc.objects.push(obj);
      this.selectedId = obj.id;
      this.mode = 'object';
      this.clearSelection(false);
    }, 'structure');
  }

  duplicateObject(): void {
    const o = this.selected;
    if (!o) return;
    const copy: ModelObject = { ...structuredClone(o), id: uid('o'), name: o.name + ' Kopie', mesh: cloneMesh(o.mesh) };
    copy.position = [o.position[0] + 1, o.position[1], o.position[2]];
    this.change(() => {
      this.doc.objects.push(copy);
      this.selectedId = copy.id;
    }, 'structure');
  }

  /** Mirrored copy along X (handy for symmetric parts). */
  mirrorObject(): void {
    const o = this.selected;
    if (!o) return;
    const mesh = cloneMesh(o.mesh);
    for (const v of mesh.verts) v[0] = -v[0];
    ops.flipFaces(mesh, mesh.faces.keys());
    const copy: ModelObject = { ...structuredClone(o), id: uid('o'), name: o.name + ' gespiegelt', mesh };
    copy.position = [-o.position[0], o.position[1], o.position[2]];
    copy.rotation = [o.rotation[0], -o.rotation[1], -o.rotation[2]];
    this.change(() => {
      this.doc.objects.push(copy);
      this.selectedId = copy.id;
    }, 'structure');
  }

  deleteObject(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      this.doc.objects = this.doc.objects.filter((x) => x !== o);
      this.selectedId = null;
      this.mode = 'object';
      this.clearSelection(false);
    }, 'structure');
  }

  updateObject(id: string, patch: Partial<Pick<ModelObject, 'name' | 'visible' | 'position' | 'rotation' | 'scale'>>): void {
    const kind: ChangeKind = 'name' in patch || 'visible' in patch ? 'structure' : 'geometry';
    this.change(() => Object.assign(this.doc.objects.find((o) => o.id === id)!, patch), kind);
  }

  /** Moves the object origin to the center of its geometry's bottom (good pivot for Godot props). */
  originToBottom(): void {
    const o = this.selected;
    if (!o || !o.mesh.verts.length) return;
    this.change(() => {
      const { min, max } = ops.meshBounds(o.mesh);
      setOrigin(o, [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2]);
    });
  }

  /** Moves the object origin to the center of its geometry. */
  originToCenter(): void {
    const o = this.selected;
    if (!o || !o.mesh.verts.length) return;
    this.change(() => setOrigin(o, boundsCenter(o)));
  }

  /* ---------- numeric input ---------- */
  /** Object size in meters (geometry bounds × scale). */
  dimensions(): Vec3 {
    const o = this.selected;
    if (!o || !o.mesh.verts.length) return [0, 0, 0];
    const { min, max } = ops.meshBounds(o.mesh);
    return [0, 1, 2].map((i) => (max[i] - min[i]) * Math.abs(o.scale[i])) as Vec3;
  }

  setDimension(axis: number, meters: number): void {
    const o = this.selected;
    if (!o) return;
    const { min, max } = ops.meshBounds(o.mesh);
    const size = max[axis] - min[axis];
    if (!(meters > 0)) return this.notice('Maß muss größer als 0 sein.');
    if (size < 1e-9) return this.thicken(axis, meters);
    const scale = [...o.scale] as Vec3;
    scale[axis] = (meters / size) * Math.sign(o.scale[axis] || 1);
    this.updateObject(o.id, { scale });
  }

  /**
   * A flat object (e.g. a separated face) has no size on one axis, so scaling
   * can't give it height. Instead it gets a thickness: its faces are extruded
   * along that axis into a closed solid.
   */
  thicken(axis: number, meters: number): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      const n = o.mesh.faces.map((f) => ops.faceNormal(o.mesh, f)[axis]);
      if (!n.length || n.some((x) => Math.abs(x) < 0.99)) throw new Error('Das Objekt ist flach, aber nicht nur in dieser Richtung. Nutze Extrudieren im Flächen-Modus.');
      ops.solidify(o.mesh, meters / Math.abs(o.scale[axis] || 1));
    });
    this.notice('Flaches Teil hat jetzt eine Dicke bekommen.');
  }

  /** Bounds of the selected vertices in object space. */
  selectionBounds(): { min: Vec3; max: Vec3 } | null {
    const o = this.selected;
    const vs = [...this.selectedVerts()];
    if (!o || !vs.length) return null;
    return ops.meshBounds({ verts: vs.map((v) => o.mesh.verts[v]), faces: [] });
  }

  /** Moves the selection so its center lies at `value` on the axis. */
  setSelectionCenter(axis: number, value: number): void {
    const o = this.selected;
    const b = this.selectionBounds();
    if (!o || !b) return;
    const d = value - (b.min[axis] + b.max[axis]) / 2;
    this.change(() => {
      for (const v of this.selectedVerts()) o.mesh.verts[v][axis] += d;
    });
  }

  /** Stretches the selection along an axis (around its center) to `size`. */
  setSelectionSize(axis: number, size: number): void {
    const o = this.selected;
    const b = this.selectionBounds();
    if (!o || !b) return;
    const cur = b.max[axis] - b.min[axis];
    if (cur < 1e-9 || !(size >= 0)) return this.notice('Die Auswahl ist auf dieser Achse flach.');
    const c = (b.min[axis] + b.max[axis]) / 2;
    const k = size / cur;
    this.change(() => {
      for (const v of this.selectedVerts()) o.mesh.verts[v][axis] = c + (o.mesh.verts[v][axis] - c) * k;
    });
  }

  /* ---------- edit operations ---------- */
  private needFaces(): number[] {
    if (this.mode !== 'face' || !this.selFaces.size) throw new Error('Erst Flächen auswählen (Flächen-Modus).');
    return [...this.selFaces];
  }

  extrude(distance = 0.25): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => ops.extrudeFaces(o.mesh, this.needFaces(), distance));
  }

  inset(amount = 0.25): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => ops.insetFaces(o.mesh, this.needFaces(), amount));
  }

  /** Clean subdivision: each selected face becomes quads. */
  subdivide(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      const faces = this.mode === 'object' ? [...o.mesh.faces.keys()] : this.needFaces();
      const created = ops.subdivideFaces(o.mesh, faces);
      this.selFaces = this.mode === 'face' ? new Set(created) : new Set();
    });
  }

  /** Splits faces into triangles around their center. */
  poke(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      ops.pokeFaces(o.mesh, this.needFaces());
      this.selFaces.clear();
    });
  }

  private needEdges(): string[] {
    if (this.mode !== 'edge' || !this.selEdges.size) throw new Error('Erst Kanten auswählen (Kanten-Modus).');
    return [...this.selEdges];
  }

  loopCut(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      const loop = ops.loopCut(o.mesh, this.needEdges());
      this.selEdges = new Set(loop);
    });
  }

  splitEdges(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      ops.splitEdges(o.mesh, this.needEdges());
      this.selEdges.clear();
    });
  }

  collapseEdges(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      ops.collapseEdges(o.mesh, this.needEdges());
      this.selEdges.clear();
    });
  }

  smooth(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      if (this.mode !== 'object' && !this.hasEditSelection()) throw new Error('Nichts ausgewählt.');
      ops.smoothVerts(o.mesh, this.mode === 'object' ? undefined : this.selectedVerts());
    });
  }

  weld(): void {
    const o = this.selected;
    if (!o) return;
    let removed = 0;
    this.change(() => {
      removed = ops.weldVerts(o.mesh, 0.001);
      this.clearSelection(false);
    });
    this.notice(removed ? `${removed} doppelte Punkte verbunden.` : 'Keine doppelten Punkte gefunden.');
  }

  symmetrize(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      ops.symmetrizeX(o.mesh);
      this.clearSelection(false);
    });
  }

  /** Moves the selected faces into a new object. */
  separate(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      const faces = this.needFaces();
      if (faces.length === o.mesh.faces.length) throw new Error('Das wäre das ganze Objekt.');
      const set = new Set(faces);
      const mesh = cloneMesh(o.mesh);
      mesh.faces = mesh.faces.filter((_, i) => set.has(i));
      ops.removeUnusedVerts(mesh);
      ops.deleteFaces(o.mesh, faces);
      const part: ModelObject = { ...structuredClone({ ...o, mesh: { verts: [], faces: [] } }), id: uid('o'), name: o.name + ' Teil', mesh };
      setOrigin(part, boundsCenter(part)); // the new part pivots around its own center
      this.doc.objects.push(part);
      this.selectedId = part.id;
      this.mode = 'object';
      this.clearSelection(false);
    }, 'structure');
  }

  flip(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => ops.flipFaces(o.mesh, this.mode === 'face' && this.selFaces.size ? this.selFaces : o.mesh.faces.keys()));
  }

  deleteSelection(): void {
    const o = this.selected;
    if (!o) return;
    if (this.mode === 'object') return this.deleteObject();
    this.change(() => {
      if (this.mode === 'face') ops.deleteFaces(o.mesh, this.needFaces());
      else if (this.mode === 'edge') {
        const es = new Set(this.needEdges());
        ops.deleteFaces(o.mesh, o.mesh.faces.flatMap((f, i) => (f.v.some((v, k) => es.has(ops.edgeKey(v, f.v[(k + 1) % f.v.length]))) ? [i] : [])));
      }
      else if (this.selVerts.length) ops.deleteVerts(o.mesh, this.selVerts);
      else throw new Error('Nichts ausgewählt.');
      this.clearSelection(false);
    });
  }

  merge(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      const vs = [...this.selectedVerts()];
      if (vs.length < 2) throw new Error('Mindestens 2 Punkte auswählen.');
      const v = ops.mergeVerts(o.mesh, vs);
      this.selFaces.clear();
      this.selVerts = v >= 0 && this.mode === 'vertex' ? [v] : [];
    });
  }

  fillFace(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      if (this.mode !== 'vertex') throw new Error('Im Punkte-Modus 3+ Punkte der Reihe nach antippen.');
      ops.makeFace(o.mesh, this.selVerts, this.materialId);
    });
  }

  boxUV(): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => ops.boxUV(o.mesh, this.mode === 'face' && this.selFaces.size ? this.selFaces : o.mesh.faces.keys()));
  }

  /* ---------- UVs ---------- */
  /** Faces the UV editor works on: the selected faces, or the whole object. */
  uvFaces(): number[] {
    const o = this.selected;
    if (!o) return [];
    return this.mode === 'face' && this.selFaces.size ? [...this.selFaces] : [...o.mesh.faces.keys()];
  }

  /** Material shown behind the UVs (the one of the first edited face). */
  uvMaterial(): Material3D | undefined {
    const o = this.selected;
    const f = o?.mesh.faces[this.uvFaces()[0]];
    return this.doc.materials.find((m) => m.id === f?.m);
  }

  /** One undoable UV operation on the edited faces. */
  uvOp(fn: (mesh: MeshData, faces: number[]) => void): void {
    const o = this.selected;
    if (!o) return;
    this.change(() => {
      const faces = this.uvFaces();
      if (!faces.length) throw new Error('Keine Flächen.');
      fn(o.mesh, faces);
    });
  }

  /* ---------- materials ---------- */
  setMaterial(id: string): void {
    this.materialId = id;
    this.emit('settings');
  }

  /** Assigns the active material to the selected faces, or the whole selected object. */
  applyMaterial(id = this.materialId): void {
    this.materialId = id;
    const o = this.selected;
    if (!o) return this.emit('settings');
    const faces = this.mode === 'face' && this.selFaces.size ? [...this.selFaces] : [...o.mesh.faces.keys()];
    this.change(() => faces.forEach((f) => (o.mesh.faces[f].m = id)));
  }

  addMaterial(): Material3D {
    const used = new Set(this.doc.materials.map((m) => m.color));
    const color = DEFAULT_COLORS.find((c) => !used.has(c)) ?? DEFAULT_COLORS[this.doc.materials.length % DEFAULT_COLORS.length];
    const m = createMaterial(`Material ${this.doc.materials.length + 1}`, color);
    this.change(() => {
      this.doc.materials.push(m);
      this.materialId = m.id;
    }, 'structure');
    return m;
  }

  updateMaterial(id: string, patch: Partial<Omit<Material3D, 'id'>>): void {
    this.change(() => {
      const m = this.doc.materials.find((x) => x.id === id)!;
      Object.assign(m, patch);
      if ('texture' in patch && !patch.texture) delete m.texture;
    }, 'structure');
  }

  deleteMaterial(id: string): void {
    if (this.doc.materials.length < 2) return this.notice('Das letzte Material kann nicht gelöscht werden.');
    this.change(() => {
      this.doc.materials = this.doc.materials.filter((m) => m.id !== id);
      const fallback = this.doc.materials[0].id;
      for (const o of this.doc.objects) for (const f of o.mesh.faces) if (f.m === id) f.m = fallback;
      if (this.materialId === id) this.materialId = fallback;
    }, 'structure');
  }
}

function boundsCenter(o: ModelObject): Vec3 {
  const { min, max } = ops.meshBounds(o.mesh);
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
}

/** Applies scale and Euler XYZ rotation (same convention as Three.js) to a local vector. */
export function toParentSpace(o: Pick<ModelObject, 'rotation' | 'scale'>, v: Vec3): Vec3 {
  let [x, y, z] = [v[0] * o.scale[0], v[1] * o.scale[1], v[2] * o.scale[2]];
  const [rx, ry, rz] = o.rotation;
  // R = Rx * Ry * Rz, applied right to left
  [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
  [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
  [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
  return [x, y, z];
}

/** Moves the origin to local point c without moving the geometry in the world. */
function setOrigin(o: ModelObject, c: Vec3): void {
  for (const v of o.mesh.verts) for (let i = 0; i < 3; i++) v[i] -= c[i];
  const d = toParentSpace(o, c);
  for (let i = 0; i < 3; i++) o.position[i] += d[i];
}
