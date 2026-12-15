import { uid } from '../shared/ids';
import { type Pixel } from './color';
import { createCel, getCel, shallowCloneDoc, type Layer, type PixelDoc } from './document';
import { compositeFrame } from './export';
import { blit, clearRegion, compositeOver, drawLine, extractRegion, isEmpty, rectContains, rectFromCorners, rotate90, type Rect, drawRect, floodFill, flipHorizontal, flipVertical, getPixel, setPixel, shiftInto, type Surface } from './raster';

export type Tool = 'pencil' | 'eraser' | 'fill' | 'picker' | 'line' | 'rect' | 'move' | 'select';

export interface Snapshot {
  doc: PixelDoc;
  frameIndex: number;
  layerId: string;
  selection?: Rect | null;
}

interface Stroke {
  tool: Tool;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  /** Copy of the cel at stroke start (for shape preview / move). */
  original?: Uint32Array;
  /** Select tool: drawing a new marquee, or dragging the selected pixels. */
  selectMode?: 'marquee' | 'drag';
  selStart?: Rect | null;
  floating?: Surface;
  moved?: boolean;
}

const HISTORY_LIMIT = 100;

export interface EditorHistory {
  undo: Snapshot[];
  redo: Snapshot[];
}

export type ChangeKind = 'pixels' | 'structure' | 'selection' | 'settings';

/**
 * Holds the document and all editing state. Emits "change" events with
 * detail = ChangeKind. Pixel buffers are copy-on-write: anything that writes
 * pixels must go through writableCel() inside begin()/commit().
 */
export class Editor extends EventTarget {
  doc: PixelDoc;
  frameIndex = 0;
  layerId: string;
  tool: Tool = 'pencil';
  color: Pixel;
  mirrorX = false;
  onionSkin = false;
  showGrid = true;
  filledRect = false;
  /** Rectangular selection on the active cel, in document pixels. */
  selection: Rect | null = null;
  /** In-app clipboard, shared across frames, layers and documents. */
  clipboard: Surface | null = null;

  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private owned = new Set<Uint32Array>();
  private stroke: Stroke | null = null;
  private inTransaction = false;
  /** Incremented on every visible change; used by the view to cache composites. */
  version = 0;

  constructor(doc: PixelDoc) {
    super();
    this.doc = doc;
    this.layerId = doc.layers[doc.layers.length - 1].id;
    this.color = doc.palette[0] ?? 0xff000000;
  }

  /* ---------- events ---------- */

  emit(kind: ChangeKind): void {
    this.version++;
    this.dispatchEvent(new CustomEvent<ChangeKind>('change', { detail: kind }));
  }

  /** Undo/redo stacks, for persisting them together with the document. */
  get history(): EditorHistory {
    return { undo: this.undoStack, redo: this.redoStack };
  }

  /** Replaces the whole document (open / new project). Restores the given history, else clears it. */
  load(doc: PixelDoc, history?: EditorHistory): void {
    this.doc = doc;
    this.frameIndex = 0;
    this.layerId = doc.layers[doc.layers.length - 1].id;
    if (doc.palette.length) this.color = doc.palette[0];
    this.undoStack = history?.undo ?? [];
    this.redoStack = history?.redo ?? [];
    this.owned.clear();
    this.stroke = null;
    this.selection = null;
    this.emit('structure');
  }

  /* ---------- history ---------- */

  private snapshot(): Snapshot {
    return { doc: shallowCloneDoc(this.doc), frameIndex: this.frameIndex, layerId: this.layerId, selection: this.selection && { ...this.selection } };
  }

  private restore(s: Snapshot): void {
    this.doc = s.doc;
    this.frameIndex = Math.min(s.frameIndex, this.doc.frames.length - 1);
    this.layerId = this.doc.layers.some((l) => l.id === s.layerId) ? s.layerId : this.doc.layers[this.doc.layers.length - 1].id;
    this.selection = s.selection ? rectFromCorners(s.selection.x, s.selection.y, s.selection.x + s.selection.w - 1, s.selection.y + s.selection.h - 1, this.doc) : null;
    this.owned.clear();
  }

  begin(): void {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this.owned.clear();
    this.inTransaction = true;
  }

  commit(kind: ChangeKind = 'pixels'): void {
    this.inTransaction = false;
    this.emit(kind);
  }

  /** Reverts everything since begin() without leaving a history entry. */
  cancel(): void {
    const s = this.undoStack.pop();
    if (s) this.restore(s);
    this.inTransaction = false;
    this.stroke = null;
    this.emit('structure');
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): void {
    if (this.stroke) this.endStroke();
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(this.snapshot());
    this.restore(s);
    this.emit('structure');
  }

  redo(): void {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(this.snapshot());
    this.restore(s);
    this.emit('structure');
  }

  /** Runs a structural change as one undoable step. */
  mutate(fn: (doc: PixelDoc) => void, kind: ChangeKind = 'structure'): void {
    this.begin();
    fn(this.doc);
    this.commit(kind);
  }

  /** Returns a cel that may be written to in the current transaction. */
  writableCel(frameIndex = this.frameIndex, layerId = this.layerId): Uint32Array {
    if (!this.inTransaction) throw new Error('writableCel outside of a transaction');
    const frame = this.doc.frames[frameIndex];
    const cel = getCel(this.doc, frameIndex, layerId);
    if (this.owned.has(cel)) return cel;
    const copy = cel.slice();
    frame.cels[layerId] = copy;
    this.owned.add(copy);
    return copy;
  }

  private surface(data: Uint32Array): Surface {
    return { data, width: this.doc.width, height: this.doc.height };
  }

  /* ---------- selection ---------- */

  get layer(): Layer {
    return this.doc.layers.find((l) => l.id === this.layerId)!;
  }

  selectFrame(i: number): void {
    this.frameIndex = Math.max(0, Math.min(this.doc.frames.length - 1, i));
    this.emit('selection');
  }

  selectLayer(id: string): void {
    this.layerId = id;
    this.emit('selection');
  }

  setTool(t: Tool): void {
    this.tool = t;
    this.emit('settings');
  }

  setColor(p: Pixel): void {
    this.color = p;
    this.emit('settings');
  }

  /* ---------- strokes (pointer input in document pixel coordinates) ---------- */

  get isStroking(): boolean {
    return this.stroke !== null;
  }

  /** Returns false if nothing was started (e.g. picker, hidden layer). */
  startStroke(x: number, y: number): boolean {
    const tool = this.tool;
    if (tool === 'picker') {
      this.pick(x, y);
      return false;
    }
    if (tool === 'select' && !(this.selection && rectContains(this.selection, x, y))) {
      // start a new marquee; not an undo step until pixels change
      this.stroke = { tool, startX: x, startY: y, lastX: x, lastY: y, selectMode: 'marquee', selStart: this.selection };
      this.selection = rectFromCorners(x, y, x, y, this.doc);
      this.emit('selection');
      return true;
    }
    if (!this.layer.visible) {
      this.dispatchEvent(new CustomEvent('notice', { detail: 'Die aktive Ebene ist ausgeblendet.' }));
      return false;
    }
    this.begin();
    const cel = this.writableCel();
    const s = this.surface(cel);
    this.stroke = { tool, startX: x, startY: y, lastX: x, lastY: y };
    switch (tool) {
      case 'pencil':
      case 'eraser':
        this.plot(s, x, y, x, y);
        break;
      case 'fill': {
        const n = floodFill(s, x, y, this.color);
        if (this.mirrorX) floodFill(s, this.doc.width - 1 - x, y, this.color);
        this.stroke = null;
        if (n === 0) {
          this.cancel();
          return false;
        }
        this.commit();
        return false;
      }
      case 'line':
      case 'rect':
      case 'move':
        this.stroke.original = cel.slice();
        this.updateShape(s, x, y);
        break;
      case 'select': {
        // drag the selected pixels: lift them out and move them with the pointer
        const sel = this.selection!;
        this.stroke.selectMode = 'drag';
        this.stroke.selStart = { ...sel };
        this.stroke.original = cel.slice();
        this.stroke.floating = extractRegion(s, sel);
        break;
      }
    }
    this.emit('pixels');
    return true;
  }

  moveStroke(x: number, y: number): void {
    const st = this.stroke;
    if (!st || (x === st.lastX && y === st.lastY)) return;
    if (st.selectMode === 'marquee') {
      this.selection = rectFromCorners(st.startX, st.startY, x, y, this.doc);
      st.lastX = x;
      st.lastY = y;
      st.moved = true;
      this.emit('selection');
      return;
    }
    const s = this.surface(this.writableCel());
    if (st.tool === 'pencil' || st.tool === 'eraser') this.plot(s, st.lastX, st.lastY, x, y);
    else this.updateShape(s, x, y);
    st.lastX = x;
    st.lastY = y;
    this.emit('pixels');
  }

  endStroke(): void {
    const st = this.stroke;
    if (!st) return;
    this.stroke = null;
    if (st.selectMode === 'marquee') {
      // a tap without dragging clears the selection
      if (!st.moved) this.selection = null;
      this.emit('selection');
      return;
    }
    this.commit();
  }

  cancelStroke(): void {
    const st = this.stroke;
    if (!st) return;
    if (st.selectMode === 'marquee') {
      this.stroke = null;
      this.selection = st.selStart ?? null;
      this.emit('selection');
      return;
    }
    this.cancel();
  }

  private plot(s: Surface, x0: number, y0: number, x1: number, y1: number): void {
    const p = this.tool === 'eraser' ? 0 : this.color;
    drawLine(s, x0, y0, x1, y1, p);
    if (this.mirrorX) {
      const w = this.doc.width - 1;
      drawLine(s, w - x0, y0, w - x1, y1, p);
    }
  }

  private updateShape(s: Surface, x: number, y: number): void {
    const st = this.stroke!;
    const w = this.doc.width - 1;
    if (st.tool === 'move') {
      shiftInto(s, st.original!, x - st.startX, y - st.startY);
      return;
    }
    if (st.tool === 'select') {
      const from = st.selStart!;
      const to = { ...from, x: from.x + x - st.startX, y: from.y + y - st.startY };
      s.data.set(st.original!);
      clearRegion(s, from);
      blit(s, st.floating!, to.x, to.y, 'over');
      // the selection may hang over the edge while dragging; keep the full size
      this.selection = to;
      return;
    }
    s.data.set(st.original!);
    if (st.tool === 'line') {
      drawLine(s, st.startX, st.startY, x, y, this.color);
      if (this.mirrorX) drawLine(s, w - st.startX, st.startY, w - x, y, this.color);
    } else {
      drawRect(s, st.startX, st.startY, x, y, this.color, this.filledRect);
      if (this.mirrorX) drawRect(s, w - st.startX, st.startY, w - x, y, this.color, this.filledRect);
    }
  }

  pick(x: number, y: number): void {
    const own = getPixel(this.surface(getCel(this.doc, this.frameIndex, this.layerId)), x, y);
    const p = own >>> 24 ? own : getPixel(compositeFrame(this.doc, this.frameIndex), x, y);
    if (p >>> 24 === 0) return;
    this.color = p;
    this.emit('settings');
  }

  /* ---------- layers ---------- */

  addLayer(): void {
    this.mutate((doc) => {
      const layer: Layer = { id: uid('l'), name: `Ebene ${doc.layers.length + 1}`, visible: true, opacity: 1 };
      const idx = doc.layers.findIndex((l) => l.id === this.layerId);
      doc.layers.splice(idx + 1, 0, layer);
      for (const f of doc.frames) f.cels[layer.id] = createCel(doc);
      this.layerId = layer.id;
    });
  }

  duplicateLayer(): void {
    this.mutate((doc) => {
      const src = this.layer;
      const layer: Layer = { ...src, id: uid('l'), name: `${src.name} Kopie` };
      doc.layers.splice(doc.layers.indexOf(src) + 1, 0, layer);
      for (const f of doc.frames) f.cels[layer.id] = (f.cels[src.id] ?? createCel(doc)).slice();
      this.layerId = layer.id;
    });
  }

  deleteLayer(): void {
    if (this.doc.layers.length <= 1) return;
    this.mutate((doc) => {
      const idx = doc.layers.findIndex((l) => l.id === this.layerId);
      const [removed] = doc.layers.splice(idx, 1);
      for (const f of doc.frames) delete f.cels[removed.id];
      this.layerId = doc.layers[Math.max(0, idx - 1)].id;
    });
  }

  moveLayer(delta: number): void {
    const idx = this.doc.layers.findIndex((l) => l.id === this.layerId);
    const to = idx + delta;
    if (to < 0 || to >= this.doc.layers.length) return;
    this.mutate((doc) => {
      const [l] = doc.layers.splice(idx, 1);
      doc.layers.splice(to, 0, l);
    });
  }

  mergeLayerDown(): void {
    const idx = this.doc.layers.findIndex((l) => l.id === this.layerId);
    if (idx <= 0) return;
    this.mutate((doc) => {
      const top = doc.layers[idx];
      const below = doc.layers[idx - 1];
      for (let f = 0; f < doc.frames.length; f++) {
        const dst = this.writableCel(f, below.id);
        const src = doc.frames[f].cels[top.id];
        if (src) compositeOver(dst, src, top.opacity);
        delete doc.frames[f].cels[top.id];
      }
      doc.layers.splice(idx, 1);
      this.layerId = below.id;
    });
  }

  updateLayer(id: string, patch: Partial<Omit<Layer, 'id'>>): void {
    this.mutate((doc) => Object.assign(doc.layers.find((l) => l.id === id)!, patch));
  }

  /* ---------- frames ---------- */

  addFrame(duplicate = false): void {
    this.mutate((doc) => {
      const src = doc.frames[this.frameIndex];
      const cels: Record<string, Uint32Array> = {};
      for (const l of doc.layers) cels[l.id] = duplicate && src.cels[l.id] ? src.cels[l.id].slice() : createCel(doc);
      doc.frames.splice(this.frameIndex + 1, 0, { id: uid('f'), cels });
      this.frameIndex++;
    });
  }

  deleteFrame(): void {
    if (this.doc.frames.length <= 1) return;
    this.mutate((doc) => {
      doc.frames.splice(this.frameIndex, 1);
      this.frameIndex = Math.min(this.frameIndex, doc.frames.length - 1);
    });
  }

  moveFrame(delta: number): void {
    const to = this.frameIndex + delta;
    if (to < 0 || to >= this.doc.frames.length) return;
    this.mutate((doc) => {
      const [f] = doc.frames.splice(this.frameIndex, 1);
      doc.frames.splice(to, 0, f);
      this.frameIndex = to;
    });
  }

  /* ---------- whole-cel operations ---------- */

  flip(axis: 'h' | 'v'): void {
    if (this.selection) return this.transformSelection((r) => {
      if (axis === 'h') flipHorizontal(r);
      else flipVertical(r);
      return r;
    });
    this.mutate(() => {
      const s = this.surface(this.writableCel());
      if (axis === 'h') flipHorizontal(s);
      else flipVertical(s);
    }, 'pixels');
  }

  clearCel(): void {
    this.mutate(() => this.writableCel().fill(0), 'pixels');
  }

  /** Changes the canvas size. anchor: 0..1 per axis (0.5 = centered). */
  resize(width: number, height: number, anchorX = 0.5, anchorY = 0.5): void {
    if (width === this.doc.width && height === this.doc.height) return;
    this.selection = null;
    this.mutate((doc) => {
      const ox = Math.round((width - doc.width) * anchorX);
      const oy = Math.round((height - doc.height) * anchorY);
      for (const f of doc.frames) {
        for (const id of Object.keys(f.cels)) {
          const src = f.cels[id];
          const dst = new Uint32Array(width * height);
          for (let y = 0; y < doc.height; y++) {
            const ty = y + oy;
            if (ty < 0 || ty >= height) continue;
            for (let x = 0; x < doc.width; x++) {
              const tx = x + ox;
              if (tx >= 0 && tx < width) dst[ty * width + tx] = src[y * doc.width + x];
            }
          }
          f.cels[id] = dst;
        }
      }
      doc.width = width;
      doc.height = height;
    });
  }

  /* ---------- selection & clipboard ---------- */

  selectAll(): void {
    this.selection = { x: 0, y: 0, w: this.doc.width, h: this.doc.height };
    this.emit('selection');
  }

  deselect(): void {
    if (!this.selection) return;
    this.selection = null;
    this.emit('selection');
  }

  /** Selection clipped to the canvas (it can hang over the edge after a drag). */
  private clippedSelection(): Rect | null {
    const r = this.selection;
    return r && rectFromCorners(r.x, r.y, r.x + r.w - 1, r.y + r.h - 1, this.doc);
  }

  /** Copies the selection (or the whole cel) of the active layer. */
  copy(): boolean {
    const r = this.clippedSelection() ?? { x: 0, y: 0, w: this.doc.width, h: this.doc.height };
    const region = extractRegion(this.surface(getCel(this.doc, this.frameIndex, this.layerId)), r);
    if (isEmpty(region)) return false;
    this.clipboard = region;
    this.emit('settings');
    return true;
  }

  cut(): boolean {
    if (!this.copy()) return false;
    this.deleteSelection();
    return true;
  }

  deleteSelection(): void {
    const r = this.clippedSelection();
    if (!r) return this.clearCel();
    this.mutate(() => clearRegion(this.surface(this.writableCel()), r), 'pixels');
  }

  /**
   * Pastes the clipboard (or the given image) into the active cel and selects
   * it, so it can be dragged into place with the select tool.
   */
  paste(src: Surface | null = this.clipboard): void {
    if (!src) return;
    if (!this.layer.visible) {
      this.dispatchEvent(new CustomEvent('notice', { detail: 'Die aktive Ebene ist ausgeblendet.' }));
      return;
    }
    const at = this.clippedSelection() ?? { x: 0, y: 0 };
    this.mutate(() => {
      blit(this.surface(this.writableCel()), src, at.x, at.y, 'over');
      this.selection = { x: at.x, y: at.y, w: src.width, h: src.height };
      this.tool = 'select';
    }, 'pixels');
  }

  /** Rotates the selected pixels by 90° around the selection's centre. */
  rotateSelection(clockwise = true): void {
    if (!this.selection) this.selectAll();
    this.transformSelection((r) => rotate90(r, clockwise));
  }

  private transformSelection(fn: (region: Surface) => Surface): void {
    const r = this.clippedSelection();
    if (!r) return;
    this.mutate(() => {
      const s = this.surface(this.writableCel());
      const out = fn(extractRegion(s, r));
      clearRegion(s, r);
      // centre on the old rect, but keep it on the canvas where it fits
      const fit = (v: number, size: number, max: number) => (size <= max ? Math.max(0, Math.min(v, max - size)) : v);
      const x = fit(r.x + Math.floor((r.w - out.width) / 2), out.width, this.doc.width);
      const y = fit(r.y + Math.floor((r.h - out.height) / 2), out.height, this.doc.height);
      blit(s, out, x, y, 'replace');
      this.selection = { x, y, w: out.width, h: out.height };
    }, 'pixels');
  }

  /* ---------- palette ---------- */

  setPalette(palette: Pixel[]): void {
    this.mutate((doc) => {
      doc.palette = [...palette];
    }, 'settings');
  }

  addToPalette(p: Pixel): void {
    if (this.doc.palette.includes(p)) return;
    this.mutate((doc) => doc.palette.push(p), 'settings');
  }

  removeFromPalette(p: Pixel): void {
    this.mutate((doc) => {
      doc.palette = doc.palette.filter((c) => c !== p);
    }, 'settings');
  }

  /* ---------- misc ---------- */

  setFps(fps: number): void {
    this.mutate((doc) => {
      doc.fps = Math.max(1, Math.min(60, Math.round(fps)));
    }, 'settings');
  }

  rename(name: string): void {
    this.mutate((doc) => {
      doc.name = name.trim() || 'Unbenannt';
    }, 'settings');
  }

  /** Puts a surface into the current cel (e.g. pasted/imported image), top-left aligned. */
  stamp(src: Surface): void {
    this.mutate(() => {
      const dst = this.surface(this.writableCel());
      for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
        const p = src.data[y * src.width + x];
        if (p >>> 24) setPixel(dst, x, y, p);
      }
    }, 'pixels');
  }
}
