import { uid } from '../shared/ids';
import { hexToPixel, pixelToHex, type Pixel } from './color';

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  /** 0..1 */
  opacity: number;
}

export interface Frame {
  id: string;
  /** Pixel data per layer id, width*height entries. Treated as immutable once shared with history. */
  cels: Record<string, Uint32Array>;
}

export interface PixelDoc {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  palette: Pixel[];
  /** Bottom to top. */
  layers: Layer[];
  frames: Frame[];
}

export const MAX_SIZE = 512;

export function createCel(doc: Pick<PixelDoc, 'width' | 'height'>): Uint32Array {
  return new Uint32Array(doc.width * doc.height);
}

export function createDoc(opts: { name?: string; width: number; height: number; palette: Pixel[] }): PixelDoc {
  const layer: Layer = { id: uid('l'), name: 'Ebene 1', visible: true, opacity: 1 };
  const doc: PixelDoc = {
    id: uid('d'),
    name: opts.name ?? 'Unbenannt',
    width: opts.width,
    height: opts.height,
    fps: 8,
    palette: [...opts.palette],
    layers: [layer],
    frames: [],
  };
  doc.frames.push({ id: uid('f'), cels: { [layer.id]: createCel(doc) } });
  return doc;
}

/**
 * Structural clone that shares cel buffers. Used for undo snapshots: cels are
 * copy-on-write (see Editor.writableCel), so sharing them is safe.
 */
export function shallowCloneDoc(doc: PixelDoc): PixelDoc {
  return {
    ...doc,
    palette: [...doc.palette],
    layers: doc.layers.map((l) => ({ ...l })),
    frames: doc.frames.map((f) => ({ id: f.id, cels: { ...f.cels } })),
  };
}

/** Full clone including pixel data. */
export function deepCloneDoc(doc: PixelDoc): PixelDoc {
  const c = shallowCloneDoc(doc);
  for (const f of c.frames) for (const k of Object.keys(f.cels)) f.cels[k] = f.cels[k].slice();
  return c;
}

export function getCel(doc: PixelDoc, frameIndex: number, layerId: string): Uint32Array {
  const frame = doc.frames[frameIndex];
  let cel = frame.cels[layerId];
  if (!cel) {
    cel = createCel(doc);
    frame.cels[layerId] = cel;
  }
  return cel;
}

/* ---------- File format (portable JSON) ---------- */

export const FILE_FORMAT = 'gameart-pixel';
export const FILE_VERSION = 1;

interface SerializedDoc {
  format: typeof FILE_FORMAT;
  version: number;
  name: string;
  width: number;
  height: number;
  fps: number;
  palette: string[];
  layers: Layer[];
  frames: { cels: Record<string, string> }[];
}

function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function serializeDoc(doc: PixelDoc): string {
  const data: SerializedDoc = {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    fps: doc.fps,
    palette: doc.palette.map(pixelToHex),
    layers: doc.layers,
    frames: doc.frames.map((f) => {
      const cels: Record<string, string> = {};
      for (const l of doc.layers) {
        const cel = f.cels[l.id];
        if (cel && cel.some((p) => p !== 0)) cels[l.id] = bytesToBase64(new Uint8Array(cel.buffer, cel.byteOffset, cel.byteLength));
      }
      return { cels };
    }),
  };
  return JSON.stringify(data);
}

export function deserializeDoc(json: string): PixelDoc {
  const data = JSON.parse(json) as SerializedDoc;
  if (data.format !== FILE_FORMAT) throw new Error('Keine Gameart-Pixeldatei.');
  if (data.version > FILE_VERSION) throw new Error('Datei stammt aus einer neueren Version der App.');
  const { width, height } = data;
  if (!(width > 0 && height > 0 && width <= MAX_SIZE && height <= MAX_SIZE)) throw new Error('Ungültige Bildgröße.');
  const size = width * height;
  const layers = data.layers.map((l) => ({ id: l.id, name: l.name, visible: l.visible !== false, opacity: l.opacity ?? 1 }));
  const frames: Frame[] = data.frames.map((f) => {
    const cels: Record<string, Uint32Array> = {};
    for (const l of layers) {
      const b64 = f.cels[l.id];
      if (b64) {
        const bytes = base64ToBytes(b64);
        if (bytes.length !== size * 4) throw new Error('Beschädigte Pixeldaten.');
        cels[l.id] = new Uint32Array(bytes.buffer, 0, size);
      } else {
        cels[l.id] = new Uint32Array(size);
      }
    }
    return { id: uid('f'), cels };
  });
  if (!layers.length || !frames.length) throw new Error('Datei enthält keine Ebenen oder Frames.');
  return {
    id: uid('d'),
    name: data.name || 'Importiert',
    width,
    height,
    fps: data.fps || 8,
    palette: data.palette.map(hexToPixel),
    layers,
    frames,
  };
}
