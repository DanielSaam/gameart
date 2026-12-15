/**
 * Pixels are stored as 32-bit values in a Uint32Array that shares its buffer
 * with RGBA bytes (ImageData layout). On little-endian machines (all relevant
 * browsers) the packed value is therefore 0xAABBGGRR.
 */
export type Pixel = number;

export const TRANSPARENT: Pixel = 0;

export function rgbaToPixel(r: number, g: number, b: number, a = 255): Pixel {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function pixelToRgba(p: Pixel): [number, number, number, number] {
  return [p & 0xff, (p >>> 8) & 0xff, (p >>> 16) & 0xff, (p >>> 24) & 0xff];
}

/** Accepts #rgb, #rrggbb, #rrggbbaa (with or without #). */
export function hexToPixel(hex: string): Pixel {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) throw new Error(`Ungültige Farbe: ${hex}`);
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255;
  return rgbaToPixel(r, g, b, a);
}

const hx = (n: number) => n.toString(16).padStart(2, '0');

/** #rrggbb, or #rrggbbaa when not fully opaque. */
export function pixelToHex(p: Pixel): string {
  const [r, g, b, a] = pixelToRgba(p);
  return '#' + hx(r) + hx(g) + hx(b) + (a === 255 ? '' : hx(a));
}
