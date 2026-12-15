import type { Pixel } from './color';

/** A cel plus its dimensions. */
export interface Surface {
  data: Uint32Array;
  width: number;
  height: number;
}

export function inBounds(s: Surface, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < s.width && y < s.height;
}

export function getPixel(s: Surface, x: number, y: number): Pixel {
  return inBounds(s, x, y) ? s.data[y * s.width + x] : 0;
}

export function setPixel(s: Surface, x: number, y: number, p: Pixel): void {
  if (inBounds(s, x, y)) s.data[y * s.width + x] = p;
}

/** Calls fn for every integer point on the line (Bresenham), endpoints included. */
export function forEachLinePoint(x0: number, y0: number, x1: number, y1: number, fn: (x: number, y: number) => void): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    fn(x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

export function drawLine(s: Surface, x0: number, y0: number, x1: number, y1: number, p: Pixel): void {
  forEachLinePoint(x0, y0, x1, y1, (x, y) => setPixel(s, x, y, p));
}

export function drawRect(s: Surface, x0: number, y0: number, x1: number, y1: number, p: Pixel, filled = false): void {
  const minX = Math.min(x0, x1), maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (filled || y === minY || y === maxY || x === minX || x === maxX) setPixel(s, x, y, p);
    }
  }
}

/** Contiguous 4-neighbour flood fill. Returns the number of pixels changed. */
export function floodFill(s: Surface, x: number, y: number, p: Pixel): number {
  if (!inBounds(s, x, y)) return 0;
  const { data, width, height } = s;
  const target = data[y * width + x];
  if (target === p) return 0;
  let count = 0;
  const stack: number[] = [x, y];
  while (stack.length) {
    const cy = stack.pop()!;
    let cx = stack.pop()!;
    // move left to the start of this span
    while (cx > 0 && data[cy * width + cx - 1] === target) cx--;
    let spanUp = false;
    let spanDown = false;
    for (; cx < width && data[cy * width + cx] === target; cx++) {
      data[cy * width + cx] = p;
      count++;
      if (cy > 0) {
        const up = data[(cy - 1) * width + cx] === target;
        if (up && !spanUp) stack.push(cx, cy - 1);
        spanUp = up;
      }
      if (cy < height - 1) {
        const down = data[(cy + 1) * width + cx] === target;
        if (down && !spanDown) stack.push(cx, cy + 1);
        spanDown = down;
      }
    }
  }
  return count;
}

/** Copies src into dst shifted by (dx, dy); pixels moved outside are dropped. */
export function shiftInto(dst: Surface, src: Uint32Array, dx: number, dy: number): void {
  const { width, height } = dst;
  dst.data.fill(0);
  for (let y = 0; y < height; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= height) continue;
    for (let x = 0; x < width; x++) {
      const sx = x - dx;
      if (sx < 0 || sx >= width) continue;
      dst.data[y * width + x] = src[sy * width + sx];
    }
  }
}

export function flipHorizontal(s: Surface): void {
  const { data, width, height } = s;
  for (let y = 0; y < height; y++) data.subarray(y * width, (y + 1) * width).reverse();
}

export function flipVertical(s: Surface): void {
  const { data, width, height } = s;
  const tmp = new Uint32Array(width);
  for (let y = 0; y < height >> 1; y++) {
    const a = data.subarray(y * width, (y + 1) * width);
    const b = data.subarray((height - 1 - y) * width, (height - y) * width);
    tmp.set(a);
    a.set(b);
    b.set(tmp);
  }
}

/** Alpha-composites src over dst (both premultiplied=false RGBA packed pixels). */
export function compositeOver(dst: Uint32Array, src: Uint32Array, opacity = 1): void {
  const n = dst.length;
  for (let i = 0; i < n; i++) {
    const s = src[i];
    let sa = s >>> 24;
    if (sa === 0) continue;
    if (opacity < 1) sa = Math.round(sa * opacity);
    if (sa === 0) continue;
    const d = dst[i];
    const da = d >>> 24;
    if (sa === 255 || da === 0) {
      dst[i] = ((sa << 24) | (s & 0xffffff)) >>> 0;
      continue;
    }
    const saf = sa / 255;
    const daf = (da / 255) * (1 - saf);
    const oa = saf + daf;
    const mix = (shift: number) => Math.round((((s >>> shift) & 0xff) * saf + ((d >>> shift) & 0xff) * daf) / oa);
    dst[i] = ((Math.round(oa * 255) << 24) | (mix(16) << 16) | (mix(8) << 8) | mix(0)) >>> 0;
  }
}

/** Nearest-neighbour upscale by an integer factor. */
export function scaleNearest(src: Surface, factor: number): Surface {
  if (factor === 1) return { data: src.data.slice(), width: src.width, height: src.height };
  const width = src.width * factor;
  const height = src.height * factor;
  const data = new Uint32Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = (y / factor) | 0;
    for (let x = 0; x < width; x++) data[y * width + x] = src.data[sy * src.width + ((x / factor) | 0)];
  }
  return { data, width, height };
}

/* ---------- regions (selection, clipboard, import) ---------- */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Normalised rect spanning two corner pixels (inclusive), clipped to the surface. */
export function rectFromCorners(x0: number, y0: number, x1: number, y1: number, bounds: { width: number; height: number }): Rect | null {
  const minX = Math.max(0, Math.min(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxX = Math.min(bounds.width - 1, Math.max(x0, x1));
  const maxY = Math.min(bounds.height - 1, Math.max(y0, y1));
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

export function rectContains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

/** Copies a region out of a surface (pixels outside the surface are transparent). */
export function extractRegion(s: Surface, r: Rect): Surface {
  const out: Surface = { data: new Uint32Array(r.w * r.h), width: r.w, height: r.h };
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) out.data[y * r.w + x] = getPixel(s, r.x + x, r.y + y);
  return out;
}

export function clearRegion(s: Surface, r: Rect): void {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) setPixel(s, x, y, 0);
}

/**
 * Draws src into dst at (ox, oy), clipped. mode "over" keeps dst where src is
 * transparent; "replace" copies transparency too.
 */
export function blit(dst: Surface, src: Surface, ox: number, oy: number, mode: 'over' | 'replace' = 'over'): void {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const p = src.data[y * src.width + x];
      if (mode === 'over' && p >>> 24 === 0) continue;
      setPixel(dst, ox + x, oy + y, p);
    }
  }
}

/** Returns a copy rotated 90° clockwise (or counter-clockwise). */
export function rotate90(s: Surface, clockwise = true): Surface {
  const { width: w, height: h } = s;
  const out: Surface = { data: new Uint32Array(w * h), width: h, height: w };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = clockwise ? h - 1 - y : y;
      const ny = clockwise ? x : w - 1 - x;
      out.data[ny * h + nx] = s.data[y * w + x];
    }
  }
  return out;
}

export function isEmpty(s: Surface): boolean {
  return !s.data.some((p) => p >>> 24 !== 0);
}

/**
 * Splits a spritesheet into frames, row by row. Partial cells at the right or
 * bottom edge are ignored; empty cells are dropped when skipEmpty is set.
 */
export function sliceSheet(sheet: Surface, frameW: number, frameH: number, opts: { offsetX?: number; offsetY?: number; gap?: number; skipEmpty?: boolean } = {}): Surface[] {
  const { offsetX = 0, offsetY = 0, gap = 0, skipEmpty = true } = opts;
  const frames: Surface[] = [];
  for (let y = offsetY; y + frameH <= sheet.height; y += frameH + gap) {
    for (let x = offsetX; x + frameW <= sheet.width; x += frameW + gap) {
      const f = extractRegion(sheet, { x, y, w: frameW, h: frameH });
      if (!skipEmpty || !isEmpty(f)) frames.push(f);
    }
  }
  return frames;
}

/** Guesses the frame size of a sheet: square frames along the shorter side if they tile evenly. */
export function guessFrameSize(width: number, height: number): { w: number; h: number } {
  if (width >= height && width % height === 0) return { w: height, h: height };
  if (height > width && height % width === 0) return { w: width, h: width };
  return { w: width, h: height };
}
