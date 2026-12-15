import {
  ACESFilmicToneMapping,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  GridHelper,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  Scene,
  Sphere,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { ModelEditor } from './editor';
import { buildGeometry, edgePositions, type BuiltGeometry } from './geometry';
import { TextureCache, threeMaterial } from './materials';
import { parseEdge, triangulate, uniqueEdges } from './meshops';
import type { ModelObject, Vec3 } from './model';

const ACCENT = 0x5aa9ff;
const SELECT = 0xffa53a;

interface ObjView {
  mesh: Mesh;
  built: BuiltGeometry;
}

/**
 * Three.js view of a ModelEditor: renders on demand, handles orbit/zoom
 * (one finger orbits, two fingers pan + pinch zoom), the transform gizmo and
 * tap picking of objects, vertices and faces.
 */
export class Viewport {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(50, 1, 0.05, 500);
  readonly orbit: OrbitControls;
  readonly gizmo: TransformControls;
  private views = new Map<string, ObjView>();
  private materials = new Map<string, MeshStandardMaterial>();
  private textures = new TextureCache(() => this.requestRender());
  private overlay = new Group();
  private pivot = new Object3D();
  private raycaster = new Raycaster();
  private frameRequested = false;
  private dragStart: { pivotInv: Matrix4; verts: Map<number, Vector3> } | null = null;

  constructor(
    private ed: ModelEditor,
    private canvas: HTMLCanvasElement,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.scene.background = new Color(0x141419);

    this.scene.add(new HemisphereLight(0xffffff, 0x50505e, 1.6));
    const sun = new DirectionalLight(0xffffff, 1.8);
    sun.position.set(3, 6, 4);
    this.scene.add(sun);
    const grid = new GridHelper(20, 20, 0x5a5a70, 0x2c2c38);
    grid.position.y = -0.0005;
    this.scene.add(grid);
    this.scene.add(this.axisLines());
    this.scene.add(this.overlay, this.pivot);

    this.camera.position.set(3, 2.5, 4);
    // The gizmo is created first so it sees pointer events before the orbit controls.
    this.gizmo = new TransformControls(this.camera, canvas);
    this.gizmo.setSize(1.15);
    this.scene.add(this.gizmo.getHelper());
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.target.set(0, 0.5, 0);
    this.orbit.zoomToCursor = true;
    this.orbit.update();

    this.orbit.addEventListener('change', () => this.requestRender());
    this.gizmo.addEventListener('change', () => this.requestRender());
    this.gizmo.addEventListener('dragging-changed', (e) => (this.orbit.enabled = !e.value));
    this.gizmo.addEventListener('mouseDown', () => this.onGizmoStart());
    this.gizmo.addEventListener('objectChange', () => this.onGizmoChange());
    this.gizmo.addEventListener('mouseUp', () => this.onGizmoEnd());

    this.setupTapPicking();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.sync();
  }

  private axisLines(): LineSegments {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([-10, 0, 0, 10, 0, 0, 0, 0, -10, 0, 0, 10], 3));
    g.setAttribute('color', new Float32BufferAttribute([0.8, 0.3, 0.3, 0.8, 0.3, 0.3, 0.3, 0.45, 0.8, 0.3, 0.45, 0.8], 3));
    return new LineSegments(g, new LineBasicMaterial({ vertexColors: true }));
  }

  private resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  requestRender(): void {
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => {
      this.frameRequested = false;
      this.render();
    });
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  /* ---------- document → scene ---------- */
  private syncMaterials() {
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
    const editing = this.ed.mode !== 'object';
    const pngs = new Set<string>();
    for (const m of this.ed.doc.materials) {
      if (m.texture) pngs.add(m.texture.png);
      const mat = threeMaterial(m, m.texture ? this.textures.get(m.texture.png) : null);
      if (editing) {
        // let edge lines and highlights sit on top without z-fighting
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = 1;
        mat.polygonOffsetUnits = 1;
      }
      this.materials.set(m.id, mat);
    }
    this.textures.prune(pngs);
  }

  private buildObject(o: ModelObject): ObjView {
    const built = buildGeometry(o.mesh);
    const fallback = this.materials.values().next().value!;
    const mesh = new Mesh(
      built.geometry,
      built.materialIds.map((id) => this.materials.get(id) ?? fallback),
    );
    mesh.userData.id = o.id;
    mesh.position.set(...o.position);
    mesh.rotation.set(...o.rotation);
    mesh.scale.set(...o.scale);
    mesh.visible = o.visible;
    return { mesh, built };
  }

  /** Rebuilds the whole scene from the document (cheap for low-poly models). */
  sync(): void {
    if (this.gizmo.dragging) return;
    this.syncMaterials();
    for (const v of this.views.values()) {
      v.mesh.removeFromParent();
      v.built.geometry.dispose();
    }
    this.views.clear();
    for (const o of this.ed.doc.objects) {
      const v = this.buildObject(o);
      this.views.set(o.id, v);
      this.scene.add(v.mesh);
    }
    this.syncOverlay();
  }

  /** Selection outline, edit-mode wireframe/points/face highlights and gizmo attachment. */
  syncOverlay(): void {
    this.drawOverlay();
    this.attachGizmo();
    this.requestRender();
  }

  private drawOverlay(): void {
    for (const c of [...this.overlay.children]) {
      c.removeFromParent();
      disposeDeep(c);
    }
    const ed = this.ed;
    const o = ed.selected;
    const view = o && this.views.get(o.id);
    if (!o || !view) return;

    const holder = new Group();
    holder.matrixAutoUpdate = false;
    view.mesh.updateMatrix();
    holder.matrix.copy(view.mesh.matrix);
    this.overlay.add(holder);

    const edges = new BufferGeometry();
    edges.setAttribute('position', new BufferAttribute(edgePositions(o.mesh), 3));
    const editing = ed.mode !== 'object';
    holder.add(new LineSegments(edges, new LineBasicMaterial({ color: editing ? 0x15151c : ACCENT, transparent: true, opacity: editing ? 0.8 : 1 })));

    if (ed.mode === 'vertex') {
      const sel = new Set(ed.selVerts);
      const pos: number[] = [];
      const col: number[] = [];
      const cSel = new Color(SELECT);
      const cDef = new Color(0x15151c);
      o.mesh.verts.forEach((v, i) => {
        pos.push(...v);
        const c = sel.has(i) ? cSel : cDef;
        col.push(c.r, c.g, c.b);
      });
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      const pts = new Points(g, new PointsMaterial({ size: 9, sizeAttenuation: false, vertexColors: true, depthTest: false }));
      pts.renderOrder = 2;
      holder.add(pts);
    }
    if (ed.mode === 'edge' && ed.selEdges.size) {
      const pos: number[] = [];
      for (const k of ed.selEdges) {
        const [a, b] = parseEdge(k);
        if (o.mesh.verts[a] && o.mesh.verts[b]) pos.push(...o.mesh.verts[a], ...o.mesh.verts[b]);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      const lines = new LineSegments(g, new LineBasicMaterial({ color: SELECT, depthTest: false }));
      lines.renderOrder = 3;
      const ends = new Points(g, new PointsMaterial({ color: SELECT, size: 6, sizeAttenuation: false, depthTest: false }));
      ends.renderOrder = 3;
      holder.add(lines, ends);
    }
    if (ed.mode === 'face' && ed.selFaces.size) {
      const pos: number[] = [];
      for (const fi of ed.selFaces) {
        const f = o.mesh.faces[fi];
        for (const tri of triangulate(f)) for (const c of tri) pos.push(...o.mesh.verts[f.v[c]]);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      holder.add(new Mesh(g, new MeshBasicMaterial({ color: SELECT, transparent: true, opacity: 0.55, depthWrite: false })));
    }

  }

  private attachGizmo(): void {
    const ed = this.ed;
    const o = ed.selected;
    const view = o && this.views.get(o.id);
    this.gizmo.detach();
    this.gizmo.setMode(ed.gizmo);
    this.gizmo.setTranslationSnap(ed.snap ? ed.snapStep.move : null);
    this.gizmo.setRotationSnap(ed.snap ? ed.snapStep.rotate : null);
    this.gizmo.setScaleSnap(ed.snap ? ed.snapStep.scale : null);
    if (!o || !view) return;
    if (ed.mode === 'object') {
      if (o.visible) this.gizmo.attach(view.mesh);
    } else {
      const vs = ed.selectedVerts();
      if (vs.size) {
        const c = new Vector3();
        for (const i of vs) c.add(new Vector3(...o.mesh.verts[i]));
        c.divideScalar(vs.size).applyMatrix4(view.mesh.matrix);
        this.pivot.position.copy(c);
        this.pivot.rotation.set(0, 0, 0);
        this.pivot.scale.set(1, 1, 1);
        this.pivot.updateMatrixWorld();
        this.gizmo.attach(this.pivot);
      }
    }
  }

  /* ---------- gizmo ---------- */
  private onGizmoStart() {
    this.ed.beginChange();
    const o = this.ed.selected;
    const view = o && this.views.get(o.id);
    if (!o || !view || this.ed.mode === 'object') return (this.dragStart = null);
    view.mesh.updateMatrixWorld();
    this.pivot.updateMatrixWorld();
    const verts = new Map<number, Vector3>();
    for (const i of this.ed.selectedVerts()) verts.set(i, new Vector3(...o.mesh.verts[i]).applyMatrix4(view.mesh.matrixWorld));
    this.dragStart = { pivotInv: this.pivot.matrixWorld.clone().invert(), verts };
  }

  private onGizmoChange() {
    const o = this.ed.selected;
    const view = o && this.views.get(o.id);
    if (!o || !view) return;
    if (this.ed.mode === 'object') {
      const m = view.mesh;
      o.position = m.position.toArray() as Vec3;
      o.rotation = [m.rotation.x, m.rotation.y, m.rotation.z];
      o.scale = m.scale.toArray() as Vec3;
      this.refreshOverlayTransform(view);
      return;
    }
    if (!this.dragStart) return;
    this.pivot.updateMatrixWorld();
    const delta = this.pivot.matrixWorld.clone().multiply(this.dragStart.pivotInv);
    const toLocal = view.mesh.matrixWorld.clone().invert();
    for (const [i, start] of this.dragStart.verts) {
      const p = start.clone().applyMatrix4(delta).applyMatrix4(toLocal);
      o.mesh.verts[i] = [p.x, p.y, p.z];
    }
    // rebuild just this object while dragging
    view.built.geometry.dispose();
    const fresh = this.buildObject(o);
    view.mesh.geometry = fresh.built.geometry;
    view.built = fresh.built;
    this.drawOverlay();
  }

  private refreshOverlayTransform(view: ObjView) {
    view.mesh.updateMatrix();
    const holder = this.overlay.children[0];
    if (holder) holder.matrix.copy(view.mesh.matrix);
  }

  private onGizmoEnd() {
    this.dragStart = null;
    // let TransformControls finish its own pointerup first
    queueMicrotask(() => this.ed.endChange());
  }

  /* ---------- picking ---------- */
  private setupTapPicking() {
    let start: { x: number; y: number; t: number; id: number } | null = null;
    let pointers = 0;
    let gizmoUsed = false;
    this.canvas.addEventListener('pointerdown', (e) => {
      pointers++;
      gizmoUsed = this.gizmo.dragging;
      start = pointers === 1 && !gizmoUsed ? { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId } : null;
    });
    const end = (e: PointerEvent) => {
      pointers = Math.max(0, pointers - 1);
      if (!start || e.pointerId !== start.id) return;
      const s = start;
      start = null;
      if (e.type !== 'pointerup' || gizmoUsed || this.gizmo.dragging) return;
      if (e.button > 0) return;
      if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8 || performance.now() - s.t > 500) return;
      this.pick(e.clientX, e.clientY);
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.addEventListener('pointermove', (e) => {
      if (start && e.pointerId === start.id && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) start = null;
    });
  }

  private ndc(x: number, y: number): Vector2 {
    const r = this.canvas.getBoundingClientRect();
    return new Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  }

  pick(x: number, y: number): void {
    const ed = this.ed;
    this.raycaster.setFromCamera(this.ndc(x, y), this.camera);
    if (ed.mode === 'object') {
      const meshes = [...this.views.values()].filter((v) => v.mesh.visible).map((v) => v.mesh);
      const hit = this.raycaster.intersectObjects(meshes, false)[0];
      ed.selectObject(hit ? (hit.object.userData.id as string) : null);
      return;
    }
    const o = ed.selected;
    const view = o && this.views.get(o.id);
    if (!o || !view) return;
    if (ed.mode === 'face') {
      const hit = this.raycaster.intersectObject(view.mesh, false)[0];
      ed.tapFace(hit && hit.faceIndex != null ? view.built.triToFace[hit.faceIndex] : null);
      return;
    }
    // vertex/edge: nearest projected element within reach of a fingertip, visible ones preferred
    const r = this.canvas.getBoundingClientRect();
    const surface = this.raycaster.intersectObject(view.mesh, false)[0];
    view.mesh.updateMatrixWorld();
    const project = (v: Vec3) => {
      const w = new Vector3(...v).applyMatrix4(view.mesh.matrixWorld);
      const p = w.clone().project(this.camera);
      return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, z: p.z, dist: w.distanceTo(this.camera.position) };
    };
    if (ed.mode === 'edge') {
      const pts = o.mesh.verts.map(project);
      let bestE: string | null = null;
      let bestS = 28;
      for (const k of uniqueEdges(o.mesh)) {
        const [a, b] = parseEdge(k).map((i) => pts[i]);
        if (a.z > 1 || b.z > 1) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
        const occluded = surface && surface.distance < a.dist + (b.dist - a.dist) * t - 0.02;
        const score = d + (occluded ? 14 : 0);
        if (score < bestS) ((bestS = score), (bestE = k));
      }
      ed.tapEdge(bestE);
      return;
    }
    let best = -1;
    let bestScore = 34;
    o.mesh.verts.forEach((v, i) => {
      const w = new Vector3(...v).applyMatrix4(view.mesh.matrixWorld);
      const dist = w.distanceTo(this.camera.position);
      const p = w.clone().project(this.camera);
      if (p.z > 1) return;
      const sx = r.left + ((p.x + 1) / 2) * r.width;
      const sy = r.top + ((1 - p.y) / 2) * r.height;
      const occluded = surface && surface.distance < dist - 0.02;
      const score = Math.hypot(sx - x, sy - y) + (occluded ? 14 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    ed.tapVertex(best >= 0 ? best : null);
  }

  /* ---------- camera ---------- */
  /** Frames the selection (or the whole model). */
  frame(): void {
    const box = new Box3();
    const o = this.ed.selected;
    const targets = o ? [this.views.get(o.id)?.mesh] : [...this.views.values()].map((v) => v.mesh);
    for (const m of targets) if (m) box.expandByObject(m);
    if (box.isEmpty()) box.setFromCenterAndSize(new Vector3(0, 0.5, 0), new Vector3(1, 1, 1));
    const sphere = box.getBoundingSphere(new Sphere());
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize();
    // fit into the narrower of the vertical and horizontal field of view (phones are portrait)
    const vHalf = (this.camera.fov * Math.PI) / 360;
    const hHalf = Math.atan(Math.tan(vHalf) * this.camera.aspect);
    const dist = (Math.max(sphere.radius, 0.3) / Math.sin(Math.min(vHalf, hHalf))) * 1.1;
    this.orbit.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, dist);
    this.orbit.update();
  }

  /** Looks along an axis: 'front' (−Z), 'side' (−X), 'top' (−Y). */
  viewFrom(which: 'front' | 'side' | 'top'): void {
    const d = this.camera.position.distanceTo(this.orbit.target);
    const t = this.orbit.target;
    const dir = which === 'front' ? new Vector3(0, 0, 1) : which === 'side' ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0.0001);
    this.camera.position.copy(t).addScaledVector(dir.normalize(), d);
    this.orbit.update();
  }

  /** Small PNG preview for the project list. */
  thumbnail(size = 96): string {
    const holder = this.overlay.visible;
    const gizmo = this.gizmo.getHelper().visible;
    this.overlay.visible = false;
    this.gizmo.getHelper().visible = false;
    this.render();
    const c = document.createElement('canvas');
    const src = this.renderer.domElement;
    const s = Math.min(src.width, src.height);
    c.width = c.height = size;
    c.getContext('2d')!.drawImage(src, (src.width - s) / 2, (src.height - s) / 2, s, s, 0, 0, size, size);
    this.overlay.visible = holder;
    this.gizmo.getHelper().visible = gizmo;
    this.render();
    return c.toDataURL('image/png');
  }
}

function disposeDeep(o: Object3D) {
  o.traverse((c) => {
    const any = c as Partial<Mesh>;
    any.geometry?.dispose();
    const m = any.material;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m?.dispose();
  });
}
