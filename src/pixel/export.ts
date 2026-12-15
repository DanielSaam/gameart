import type { PixelDoc } from './document';
import { compositeOver, scaleNearest, type Surface } from './raster';

/** Flattens all visible layers of one frame. */
export function compositeFrame(doc: PixelDoc, frameIndex: number, opts: { includeHidden?: boolean } = {}): Surface {
  const data = new Uint32Array(doc.width * doc.height);
  const frame = doc.frames[frameIndex];
  for (const layer of doc.layers) {
    if (!layer.visible && !opts.includeHidden) continue;
    const cel = frame.cels[layer.id];
    if (cel) compositeOver(data, cel, layer.opacity);
  }
  return { data, width: doc.width, height: doc.height };
}

export interface SheetLayout {
  columns: number;
  rows: number;
  frameWidth: number;
  frameHeight: number;
  width: number;
  height: number;
  /** Top-left position of each frame in the sheet. */
  positions: { x: number; y: number }[];
}

/**
 * Grid layout for a spritesheet. columns <= 0 means "one row" (a horizontal
 * strip), which maps directly to Godot's Sprite2D hframes.
 */
export function sheetLayout(frameCount: number, frameWidth: number, frameHeight: number, columns = 0, padding = 0): SheetLayout {
  const cols = columns > 0 ? Math.min(columns, frameCount) : frameCount;
  const rows = Math.ceil(frameCount / cols);
  const positions = Array.from({ length: frameCount }, (_, i) => ({
    x: (i % cols) * (frameWidth + padding),
    y: Math.floor(i / cols) * (frameHeight + padding),
  }));
  return {
    columns: cols,
    rows,
    frameWidth,
    frameHeight,
    width: cols * frameWidth + (cols - 1) * padding,
    height: rows * frameHeight + (rows - 1) * padding,
    positions,
  };
}

export function buildSpritesheet(doc: PixelDoc, opts: { columns?: number; scale?: number; padding?: number } = {}): { sheet: Surface; layout: SheetLayout } {
  const scale = opts.scale ?? 1;
  const fw = doc.width * scale;
  const fh = doc.height * scale;
  const layout = sheetLayout(doc.frames.length, fw, fh, opts.columns ?? 0, opts.padding ?? 0);
  const sheet: Surface = { data: new Uint32Array(layout.width * layout.height), width: layout.width, height: layout.height };
  doc.frames.forEach((_, i) => {
    const frame = scaleNearest(compositeFrame(doc, i), scale);
    const { x: ox, y: oy } = layout.positions[i];
    for (let y = 0; y < fh; y++) sheet.data.set(frame.data.subarray(y * fw, (y + 1) * fw), (oy + y) * layout.width + ox);
  });
  return { sheet, layout };
}

/** Makes a string safe to use as a file name / Godot resource name. */
export function safeName(name: string): string {
  const s = name.trim().replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '');
  return s || 'sprite';
}

/**
 * Godot 4 SpriteFrames resource (.tres) referencing the spritesheet PNG.
 * The texture path is relative, so keep the .png next to the .tres inside
 * the Godot project. Load it into an AnimatedSprite2D's "Sprite Frames".
 */
export function godotSpriteFrames(opts: {
  texturePath: string;
  layout: SheetLayout;
  fps: number;
  animationName?: string;
  loop?: boolean;
}): string {
  const { layout } = opts;
  const n = layout.positions.length;
  const lines: string[] = [];
  lines.push(`[gd_resource type="SpriteFrames" load_steps=${n + 2} format=3]`, '');
  lines.push(`[ext_resource type="Texture2D" path="${opts.texturePath}" id="1_sheet"]`, '');
  layout.positions.forEach((p, i) => {
    lines.push(`[sub_resource type="AtlasTexture" id="AtlasTexture_${i}"]`);
    lines.push('atlas = ExtResource("1_sheet")');
    lines.push(`region = Rect2(${p.x}, ${p.y}, ${layout.frameWidth}, ${layout.frameHeight})`, '');
  });
  const frames = layout.positions
    .map((_, i) => `{\n"duration": 1.0,\n"texture": SubResource("AtlasTexture_${i}")\n}`)
    .join(', ');
  const name = (opts.animationName ?? 'default').replace(/"/g, '');
  lines.push('[resource]');
  lines.push(`animations = [{\n"frames": [${frames}],\n"loop": ${opts.loop ?? true},\n"name": &"${name}",\n"speed": ${opts.fps.toFixed(1)}\n}]`);
  return lines.join('\n') + '\n';
}

/* ---------- Browser-only helpers ---------- */

export function surfaceToCanvas(s: Surface): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = s.width;
  c.height = s.height;
  const ctx = c.getContext('2d')!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(s.data.buffer as ArrayBuffer, s.data.byteOffset, s.data.byteLength), s.width, s.height), 0, 0);
  return c;
}

export function surfaceToPngBlob(s: Surface): Promise<Blob> {
  return new Promise((resolve, reject) =>
    surfaceToCanvas(s).toBlob((b) => (b ? resolve(b) : reject(new Error('PNG-Export fehlgeschlagen.'))), 'image/png'),
  );
}

/** Reads an image file into a surface (max 512×512). */
export async function imageFileToSurface(file: Blob, maxSize = 512): Promise<Surface> {
  const bmp = await createImageBitmap(file);
  if (bmp.width > maxSize || bmp.height > maxSize) throw new Error(`Bild ist zu groß (max. ${maxSize}×${maxSize}).`);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  return { data: new Uint32Array(img.data.buffer.slice(0)), width: c.width, height: c.height };
}
