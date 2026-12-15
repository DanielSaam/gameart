import type { Editor } from './editor';
import { compositeFrame, surfaceToCanvas } from './export';

const MIN_ZOOM = 1;
const MAX_ZOOM = 64;

interface Pointer {
  x: number;
  y: number;
  type: string;
}

/**
 * Renders the document onto a canvas and turns pointer input into strokes.
 * Touch: one finger draws, two fingers pan + pinch-zoom (an accidental stroke
 * from the first finger is cancelled). Mouse: wheel zooms, right/middle drag pans.
 */
export class CanvasView {
  zoom = 8;
  panX = 0;
  panY = 0;
  private ctx: CanvasRenderingContext2D;
  private pointers = new Map<number, Pointer>();
  private drawingPointer: number | null = null;
  private panning: { lastX: number; lastY: number; lastDist: number } | null = null;
  private cache = { version: -1, frame: -1, canvas: null as HTMLCanvasElement | null, onion: null as HTMLCanvasElement | null };
  private raf = 0;
  private checker: CanvasPattern | null = null;
  private userAdjusted = false;
  private lastSize = { w: 0, h: 0 };
  /** Pixel coordinate under the cursor (mouse/pen hover), for the cursor box. */
  private hover: { x: number; y: number } | null = null;

  constructor(
    private editor: Editor,
    private canvas: HTMLCanvasElement,
  ) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onCancel);
    canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.requestRender();
    });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    editor.addEventListener('change', () => {
      const { width, height } = this.editor.doc;
      if (width !== this.lastSize.w || height !== this.lastSize.h) this.fit();
      this.requestRender();
    });
    this.resize();
  }

  private get cssWidth() {
    return this.canvas.clientWidth;
  }
  private get cssHeight() {
    return this.canvas.clientHeight;
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(this.cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(this.cssHeight * dpr));
    // keep the document fitted until the user zooms or pans themselves
    if (!this.userAdjusted && this.cssWidth > 0) this.fit();
    this.requestRender();
  }

  /** Zooms so the whole document is visible and centered. */
  fit(): void {
    const { width, height } = this.editor.doc;
    this.lastSize = { w: width, h: height };
    if (this.cssWidth <= 0) return;
    const margin = 24;
    const z = Math.min((this.cssWidth - margin * 2) / width, (this.cssHeight - margin * 2) / height);
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z >= 1 ? Math.floor(z) : z));
    this.panX = Math.round((this.cssWidth - width * this.zoom) / 2);
    this.panY = Math.round((this.cssHeight - height * this.zoom) / 2);
    this.requestRender();
  }

  zoomBy(factor: number, cx = this.cssWidth / 2, cy = this.cssHeight / 2): void {
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
    // keep the point under (cx, cy) fixed
    this.panX = cx - ((cx - this.panX) * z) / this.zoom;
    this.panY = cy - ((cy - this.panY) * z) / this.zoom;
    this.zoom = z;
    this.requestRender();
  }

  requestRender(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  private frameCanvas(): { current: HTMLCanvasElement; onion: HTMLCanvasElement | null } {
    const ed = this.editor;
    if (this.cache.version !== ed.version || this.cache.frame !== ed.frameIndex || !this.cache.canvas) {
      this.cache.canvas = surfaceToCanvas(compositeFrame(ed.doc, ed.frameIndex));
      this.cache.onion = ed.frameIndex > 0 ? surfaceToCanvas(compositeFrame(ed.doc, ed.frameIndex - 1)) : null;
      this.cache.version = ed.version;
      this.cache.frame = ed.frameIndex;
    }
    return { current: this.cache.canvas, onion: this.cache.onion };
  }

  private checkerPattern(): CanvasPattern {
    if (!this.checker) {
      const c = document.createElement('canvas');
      c.width = c.height = 2;
      const g = c.getContext('2d')!;
      g.fillStyle = '#c8c8d0';
      g.fillRect(0, 0, 2, 2);
      g.fillStyle = '#9c9cab';
      g.fillRect(0, 0, 1, 1);
      g.fillRect(1, 1, 1, 1);
      this.checker = this.ctx.createPattern(c, 'repeat')!;
    }
    return this.checker;
  }

  private render(): void {
    const { ctx, editor: ed } = this;
    const { width, height } = ed.doc;
    const dpr = this.canvas.width / Math.max(1, this.cssWidth);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    const x = this.panX, y = this.panY, w = width * this.zoom, h = height * this.zoom;

    // transparency checkerboard: cells of 8 CSS px, or 1 doc pixel when zoomed in further
    const cell = Math.max(this.zoom, 8);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(cell, cell);
    ctx.fillStyle = this.checkerPattern();
    ctx.fillRect(0, 0, w / cell, h / cell);
    ctx.restore();

    const { current, onion } = this.frameCanvas();
    if (ed.onionSkin && onion) {
      ctx.globalAlpha = 0.3;
      ctx.drawImage(onion, x, y, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(current, x, y, w, h);

    if (ed.showGrid && this.zoom >= 6) {
      ctx.beginPath();
      for (let i = 1; i < width; i++) {
        const gx = Math.round(x + i * this.zoom) + 0.5;
        ctx.moveTo(gx, y);
        ctx.lineTo(gx, y + h);
      }
      for (let j = 1; j < height; j++) {
        const gy = Math.round(y + j * this.zoom) + 0.5;
        ctx.moveTo(x, gy);
        ctx.lineTo(x + w, gy);
      }
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (ed.mirrorX) {
      ctx.strokeStyle = 'rgba(255,80,160,0.7)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y - 8);
      ctx.lineTo(x + w / 2, y + h + 8);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);

    const sel = ed.selection;
    if (sel) {
      const sx = Math.round(x + sel.x * this.zoom) + 0.5;
      const sy = Math.round(y + sel.y * this.zoom) + 0.5;
      const sw = Math.round(sel.w * this.zoom) - 1;
      const sh = Math.round(sel.h * this.zoom) - 1;
      ctx.lineWidth = 1;
      ctx.fillStyle = 'rgba(90,169,255,0.12)';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeStyle = '#000';
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(sx, sy, sw, sh);
      ctx.setLineDash([]);
    }

    if (this.hover) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + this.hover.x * this.zoom + 0.5, y + this.hover.y * this.zoom + 0.5, this.zoom - 1, this.zoom - 1);
    }
  }

  /* ---------- input ---------- */

  private toDoc(cx: number, cy: number): { x: number; y: number } {
    return { x: Math.floor((cx - this.panX) / this.zoom), y: Math.floor((cy - this.panY) / this.zoom) };
  }

  private local(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown = (e: PointerEvent): void => {
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.local(e);
    this.pointers.set(e.pointerId, { ...p, type: e.pointerType });

    const panButton = e.pointerType === 'mouse' && (e.button === 1 || e.button === 2);
    const touches = [...this.pointers.values()].filter((q) => q.type === 'touch');
    if (panButton || touches.length >= 2) {
      // second finger: abort any stroke the first finger started
      if (this.drawingPointer !== null) {
        this.editor.cancelStroke();
        this.drawingPointer = null;
      }
      this.startPan();
      return;
    }
    if (this.panning || this.drawingPointer !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.dispatchEvent('interact');
    const d = this.toDoc(p.x, p.y);
    if (this.editor.startStroke(d.x, d.y)) this.drawingPointer = e.pointerId;
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.local(e);
    if (e.pointerType !== 'touch') {
      const d = this.toDoc(p.x, p.y);
      const inside = d.x >= 0 && d.y >= 0 && d.x < this.editor.doc.width && d.y < this.editor.doc.height;
      const hv = inside ? d : null;
      if (hv?.x !== this.hover?.x || hv?.y !== this.hover?.y) {
        this.hover = hv;
        this.requestRender();
      }
    }
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    ptr.x = p.x;
    ptr.y = p.y;
    if (this.panning) {
      this.updatePan();
      return;
    }
    if (e.pointerId === this.drawingPointer) {
      // use coalesced events so fast strokes stay continuous
      const events = e.getCoalescedEvents?.() ?? [e];
      for (const ce of events.length ? events : [e]) {
        const lp = this.local(ce);
        const d = this.toDoc(lp.x, lp.y);
        this.editor.moveStroke(d.x, d.y);
      }
    }
  };

  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (e.pointerId === this.drawingPointer) {
      this.editor.endStroke();
      this.drawingPointer = null;
    }
    if (this.panning) {
      if (this.pointers.size === 0) this.panning = null;
      else this.startPan();
    }
  };

  private onCancel = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (e.pointerId === this.drawingPointer) {
      this.editor.cancelStroke();
      this.drawingPointer = null;
    }
    if (this.pointers.size === 0) this.panning = null;
  };

  private centroid(): { x: number; y: number; dist: number } {
    const pts = [...this.pointers.values()];
    const x = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const y = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const dist = pts.length >= 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
    return { x, y, dist };
  }

  private startPan(): void {
    this.userAdjusted = true;
    const c = this.centroid();
    this.panning = { lastX: c.x, lastY: c.y, lastDist: c.dist };
  }

  private updatePan(): void {
    const pan = this.panning!;
    const c = this.centroid();
    this.panX += c.x - pan.lastX;
    this.panY += c.y - pan.lastY;
    if (pan.lastDist > 0 && c.dist > 0) this.zoomBy(c.dist / pan.lastDist, c.x, c.y);
    pan.lastX = c.x;
    pan.lastY = c.y;
    pan.lastDist = c.dist;
    this.requestRender();
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.userAdjusted = true;
    const p = this.local(e);
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) this.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), p.x, p.y);
    else {
      this.panX -= e.deltaX;
      this.requestRender();
    }
  };

  private dispatchEvent(name: string): void {
    this.canvas.dispatchEvent(new CustomEvent(name, { bubbles: true }));
  }
}
