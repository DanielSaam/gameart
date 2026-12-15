import './uv.css';
import { h } from '../shared/dom';
import type { ChangeKind, ModelEditor } from './editor';
import type { Vec2 } from './model';
import { fitUVs, flipUVs, normRect, rotateUVs, scaleUVs, snapUVs, uvBounds, uvPoints, type UvPoint } from './uvedit';
import { boxUV } from './meshops';

type UvTool = 'move' | 'point' | 'rect';

const TOOLS: { id: UvTool; label: string; hint: string }[] = [
  { id: 'move', label: 'Verschieben', hint: 'Ziehen verschiebt alle gewählten Flächen auf der Textur.' },
  { id: 'point', label: 'Punkte', hint: 'Eckpunkt ziehen. Ziehen ins Leere verschiebt die Ansicht.' },
  { id: 'rect', label: 'Bereich', hint: 'Rechteck über die gewünschten Pixel ziehen – die Flächen werden darauf gelegt.' },
];

const imageCache = new Map<string, HTMLImageElement>();

/**
 * Touch-first UV editor: shows the texture of the edited faces with their UV
 * layout on top. One finger edits (depending on the tool), two fingers pan and
 * zoom. Every change shows up live in the 3D view.
 */
export class UvPanel {
  readonly el: HTMLElement;
  private canvas = h('canvas', { class: 'uv-canvas' });
  private info = h('span', { class: 'grow uv-info' });
  private hint = h('p', { class: 'hint uv-hint' });
  private toolRow = h('div', { class: 'chips' });
  private optRow = h('div', { class: 'chips' });
  private tool: UvTool = 'move';
  private snap = true;
  private separately = true;
  private scale = 200;
  private ox = 0;
  private oy = 0;
  private fitted = false;
  private rect: { a: Vec2; b: Vec2 } | null = null;
  private activePoint: UvPoint | null = null;
  private dragging = false;
  private onChange = (e: Event) => {
    if (this.dragging && (e as CustomEvent<ChangeKind>).detail === 'preview') return;
    this.render();
  };

  constructor(
    private ed: ModelEditor,
    onClose: () => void,
  ) {
    const act = (label: string, title: string, fn: () => void) => h('button', { class: 'uv-act', title, onclick: fn }, label);
    this.el = h(
      'section',
      { class: 'uv-panel' },
      h('div', { class: 'uv-head' }, h('strong', {}, 'UV-Editor'), this.info, h('button', { class: 'icon-btn', 'aria-label': 'UV-Editor schließen', onclick: onClose }, '✕')),
      h('div', { class: 'uv-stage' }, this.canvas),
      h('div', { class: 'uv-tools' }, this.toolRow, this.optRow),
      h(
        'div',
        { class: 'uv-actions' },
        act('⟲ 90°', 'Gegen den Uhrzeigersinn drehen', () => ed.uvOp((m, f) => rotateUVs(m, f, 1))),
        act('⟳ 90°', 'Im Uhrzeigersinn drehen', () => ed.uvOp((m, f) => rotateUVs(m, f, -1))),
        act('⇆', 'Waagerecht spiegeln', () => ed.uvOp((m, f) => flipUVs(m, f, 'u'))),
        act('⇅', 'Senkrecht spiegeln', () => ed.uvOp((m, f) => flipUVs(m, f, 'v'))),
        act('×2', 'Doppelt so groß', () => ed.uvOp((m, f) => scaleUVs(m, f, 2))),
        act('÷2', 'Halb so groß', () => ed.uvOp((m, f) => scaleUVs(m, f, 0.5))),
        act('Raster', 'Ecken auf Pixelkanten runden', () => {
          const [w, hh] = this.texSize();
          ed.uvOp((m, f) => snapUVs(m, f, w, hh));
        }),
        act('Ganze Textur', 'Auf die ganze Textur legen', () => ed.uvOp((m, f) => fitUVs(m, f, { u0: 0, v0: 0, u1: 1, v1: 1 }, this.separately))),
        act('Box', 'Neu projizieren (1 m = 1 Textur)', () => ed.uvOp((m, f) => boxUV(m, f))),
        act('Ansicht', 'Ansicht einpassen', () => ((this.fitted = false), this.render())),
      ),
      this.hint,
    );
    this.setupPointer();
    new ResizeObserver(() => ((this.fitted = false), this.render())).observe(this.canvas);
    ed.addEventListener('change', this.onChange);
    this.renderControls();
  }

  destroy(): void {
    this.ed.removeEventListener('change', this.onChange);
    this.el.remove();
  }

  /* ---------- helpers ---------- */
  private texSize(): [number, number] {
    const t = this.ed.uvMaterial()?.texture;
    return t ? [t.width, t.height] : [16, 16];
  }
  private image(): HTMLImageElement | null {
    const png = this.ed.uvMaterial()?.texture?.png;
    if (!png) return null;
    let img = imageCache.get(png);
    if (!img) {
      img = new Image();
      img.onload = () => this.render();
      img.src = png;
      imageCache.set(png, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }
  private toScreen([u, v]: Vec2): Vec2 {
    return [this.ox + u * this.scale, this.oy + (1 - v) * this.scale];
  }
  private toUv(x: number, y: number): Vec2 {
    return [(x - this.ox) / this.scale, 1 - (y - this.oy) / this.scale];
  }
  private local(e: PointerEvent | WheelEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  private snapUv([u, v]: Vec2): Vec2 {
    if (!this.snap) return [u, v];
    const [w, hh] = this.texSize();
    return [Math.round(u * w) / w, Math.round(v * hh) / hh];
  }
  private fitView(w: number, hh: number) {
    const o = this.ed.selected;
    const faces = this.ed.uvFaces();
    const b = o && faces.length ? uvBounds(o.mesh, faces) : { u0: 0, v0: 0, u1: 1, v1: 1 };
    const u0 = Math.min(0, b.u0);
    const v0 = Math.min(0, b.v0);
    const u1 = Math.max(1, b.u1);
    const v1 = Math.max(1, b.v1);
    this.scale = Math.max(20, Math.min((w - 24) / (u1 - u0), (hh - 24) / (v1 - v0)));
    this.ox = w / 2 - ((u0 + u1) / 2) * this.scale;
    this.oy = hh / 2 - (1 - (v0 + v1) / 2) * this.scale;
    this.fitted = true;
  }

  private renderControls() {
    this.toolRow.replaceChildren(
      ...TOOLS.map((t) => h('button', { class: 'chip' + (this.tool === t.id ? ' active' : ''), onclick: () => ((this.tool = t.id), this.renderControls()) }, t.label)),
    );
    this.optRow.replaceChildren(
      h('button', { class: 'chip' + (this.snap ? ' active' : ''), title: 'Auf Pixel einrasten', onclick: () => ((this.snap = !this.snap), this.renderControls()) }, 'Pixel-Raster'),
      this.tool === 'rect'
        ? h(
            'button',
            { class: 'chip' + (this.separately ? ' active' : ''), title: 'Jede Fläche einzeln auf den Bereich legen oder alle zusammen', onclick: () => ((this.separately = !this.separately), this.renderControls()) },
            this.separately ? 'Jede Fläche einzeln' : 'Alle zusammen',
          )
        : '',
    );
    this.hint.textContent = TOOLS.find((t) => t.id === this.tool)!.hint + ' Zwei Finger: verschieben und zoomen.';
  }

  /* ---------- drawing ---------- */
  render(): void {
    const c = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth;
    const hh = c.clientHeight;
    if (!w || !hh) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(hh * dpr);
    }
    if (!this.fitted) this.fitView(w, hh);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hh);
    ctx.imageSmoothingEnabled = false;

    const o = this.ed.selected;
    const faces = this.ed.uvFaces();
    const mat = this.ed.uvMaterial();
    const [tw, th] = this.texSize();
    const s = this.scale;

    // texture area 0..1: checkerboard, then the image (or the plain color)
    const cell = Math.max(4, s / tw);
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.ox, this.oy, s, s);
    ctx.clip();
    ctx.fillStyle = '#2a2a34';
    ctx.fillRect(this.ox, this.oy, s, s);
    ctx.fillStyle = '#33333f';
    for (let y = 0; y < s; y += cell * 2) for (let x = 0; x < s; x += cell * 2) (ctx.fillRect(this.ox + x, this.oy + y, cell, cell), ctx.fillRect(this.ox + x + cell, this.oy + y + cell, cell, cell));
    const img = this.image();
    if (img) ctx.drawImage(img, this.ox, this.oy, s, s);
    else if (mat) ((ctx.fillStyle = mat.color), ctx.fillRect(this.ox, this.oy, s, s));
    ctx.restore();

    // pixel grid when zoomed in far enough
    if (s / tw >= 8) {
      ctx.strokeStyle = '#ffffff22';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= tw; i++) (ctx.moveTo(this.ox + (i * s) / tw + 0.5, this.oy), ctx.lineTo(this.ox + (i * s) / tw + 0.5, this.oy + s));
      for (let i = 0; i <= th; i++) (ctx.moveTo(this.ox, this.oy + (i * s) / th + 0.5), ctx.lineTo(this.ox + s, this.oy + (i * s) / th + 0.5));
      ctx.stroke();
    }
    ctx.strokeStyle = '#9a9aae';
    ctx.strokeRect(this.ox + 0.5, this.oy + 0.5, s, s);

    if (!o) {
      this.info.textContent = 'Kein Objekt ausgewählt';
      return;
    }
    this.info.textContent = `${faces.length} Fläche${faces.length === 1 ? '' : 'n'} · ${mat?.texture ? `${tw}×${th} px` : 'ohne Textur'}`;

    // other faces with the same material, for orientation
    const edited = new Set(faces);
    ctx.strokeStyle = '#ffffff30';
    ctx.lineWidth = 1;
    o.mesh.faces.forEach((f, i) => {
      if (edited.has(i) || f.m !== mat?.id) return;
      this.polygon(ctx, f.uv);
      ctx.stroke();
    });

    // edited faces
    ctx.fillStyle = '#5aa9ff30';
    ctx.strokeStyle = '#5aa9ff';
    ctx.lineWidth = 1.5;
    for (const fi of faces) {
      this.polygon(ctx, o.mesh.faces[fi].uv);
      ctx.fill();
      ctx.stroke();
    }
    if (this.tool === 'point' || faces.length < 40)
      for (const p of uvPoints(o.mesh, faces)) {
        const [x, y] = this.toScreen(p.uv);
        const active = this.activePoint && p.corners[0][0] === this.activePoint.corners[0][0] && p.corners[0][1] === this.activePoint.corners[0][1];
        ctx.fillStyle = active ? '#ffa53a' : '#ffffff';
        const r = this.tool === 'point' ? 5 : 3;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }

    if (this.rect) {
      const [x0, y0] = this.toScreen(this.rect.a);
      const [x1, y1] = this.toScreen(this.rect.b);
      ctx.fillStyle = '#ffa53a33';
      ctx.strokeStyle = '#ffa53a';
      ctx.lineWidth = 2;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
  }

  private polygon(ctx: CanvasRenderingContext2D, uvs: Vec2[]) {
    ctx.beginPath();
    uvs.forEach((uv, i) => {
      const [x, y] = this.toScreen(uv);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  }

  /* ---------- input ---------- */
  private setupPointer() {
    const c = this.canvas;
    const pts = new Map<number, [number, number]>();
    let pinch: { dist: number; mid: [number, number]; scale: number; ox: number; oy: number } | null = null;
    let edit: { start: Vec2; orig: Vec2[][]; mode: UvTool | 'pan'; panStart?: [number, number, number, number] } | null = null;

    const endEdit = (commit: boolean) => {
      if (!edit) return;
      if (edit.mode === 'rect' && this.rect && commit) {
        const r = normRect(this.rect.a, this.rect.b);
        this.rect = null;
        if (r.u1 - r.u0 > 1e-6 && r.v1 - r.v0 > 1e-6) this.ed.uvOp((m, f) => fitUVs(m, f, r, this.separately));
      } else if (edit.mode === 'move' || edit.mode === 'point') {
        this.dragging = false;
        this.ed.endChange();
      }
      this.rect = null;
      this.activePoint = null;
      edit = null;
      this.render();
    };

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, this.local(e));
      if (pts.size === 2) {
        endEdit(true);
        const [a, b] = [...pts.values()];
        pinch = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], scale: this.scale, ox: this.ox, oy: this.oy };
        return;
      }
      if (pts.size > 2) return;
      const [x, y] = this.local(e);
      const o = this.ed.selected;
      const pan = e.button === 1 || e.button === 2;
      if (!o || pan) {
        edit = { start: [0, 0], orig: [], mode: 'pan', panStart: [x, y, this.ox, this.oy] };
        return;
      }
      const faces = this.ed.uvFaces();
      const uv = this.toUv(x, y);
      if (this.tool === 'rect') {
        const a = this.snapUv(uv);
        this.rect = { a, b: a };
        edit = { start: a, orig: [], mode: 'rect' };
        return;
      }
      if (this.tool === 'point') {
        let best: UvPoint | null = null;
        let bestD = 28;
        for (const p of uvPoints(o.mesh, faces)) {
          const [px, py] = this.toScreen(p.uv);
          const d = Math.hypot(px - x, py - y);
          if (d < bestD) ((bestD = d), (best = p));
        }
        if (!best) {
          edit = { start: uv, orig: [], mode: 'pan', panStart: [x, y, this.ox, this.oy] };
          return;
        }
        this.activePoint = best;
      }
      this.ed.beginChange();
      this.dragging = true;
      edit = { start: uv, orig: faces.map((f) => o.mesh.faces[f].uv.map((q) => [...q] as Vec2)), mode: this.tool };
      this.render();
    });

    c.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, this.local(e));
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const k = Math.max(20 / pinch.scale, Math.min(20000 / pinch.scale, dist / (pinch.dist || 1)));
        this.scale = pinch.scale * k;
        this.ox = mid[0] - (pinch.mid[0] - pinch.ox) * k;
        this.oy = mid[1] - (pinch.mid[1] - pinch.oy) * k;
        this.render();
        return;
      }
      if (!edit) return;
      const [x, y] = this.local(e);
      if (edit.mode === 'pan') {
        const [sx, sy, ox, oy] = edit.panStart!;
        this.ox = ox + x - sx;
        this.oy = oy + y - sy;
        return this.render();
      }
      const uv = this.toUv(x, y);
      if (edit.mode === 'rect') {
        this.rect!.b = this.snapUv(uv);
        return this.render();
      }
      const o = this.ed.selected;
      if (!o) return;
      const faces = this.ed.uvFaces();
      if (edit.mode === 'move') {
        let du = uv[0] - edit.start[0];
        let dv = uv[1] - edit.start[1];
        if (this.snap) {
          const [w, hh] = this.texSize();
          du = Math.round(du * w) / w;
          dv = Math.round(dv * hh) / hh;
        }
        faces.forEach((f, i) => (o.mesh.faces[f].uv = edit!.orig[i].map(([u, v]) => [u + du, v + dv] as Vec2)));
      } else if (edit.mode === 'point' && this.activePoint) {
        const p = this.snapUv(uv);
        this.activePoint.uv = p;
        for (const [f, ci] of this.activePoint.corners) o.mesh.faces[f].uv[ci] = [p[0], p[1]];
      }
      this.ed.emit('preview');
      this.render();
    });

    const up = (e: PointerEvent) => {
      if (!pts.delete(e.pointerId)) return;
      if (pts.size < 2) pinch = null;
      if (pts.size === 0) endEdit(e.type === 'pointerup');
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const [x, y] = this.local(e);
        const k = Math.exp(-e.deltaY * 0.0015);
        const ns = Math.max(20, Math.min(20000, this.scale * k));
        const f = ns / this.scale;
        this.ox = x - (x - this.ox) * f;
        this.oy = y - (y - this.oy) * f;
        this.scale = ns;
        this.render();
      },
      { passive: false },
    );
  }
}
