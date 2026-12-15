import { describe, expect, it } from 'vitest';
import { hexToPixel, pixelToHex, rgbaToPixel } from './color';
import { compositeOver, drawLine, drawRect, floodFill, flipHorizontal, flipVertical, scaleNearest, shiftInto, type Surface } from './raster';

const R = hexToPixel('#ff0000');
const B = hexToPixel('#0000ff');
const surf = (w: number, hgt: number): Surface => ({ data: new Uint32Array(w * hgt), width: w, height: hgt });
const rows = (s: Surface) =>
  Array.from({ length: s.height }, (_, y) => Array.from(s.data.subarray(y * s.width, (y + 1) * s.width), (p) => (p === 0 ? '.' : p === R ? 'R' : p === B ? 'B' : '?')).join(''));

describe('color', () => {
  it('round-trips hex', () => {
    expect(pixelToHex(hexToPixel('#12ab9f'))).toBe('#12ab9f');
    expect(pixelToHex(hexToPixel('#12ab9f80'))).toBe('#12ab9f80');
    expect(hexToPixel('fff')).toBe(rgbaToPixel(255, 255, 255));
  });
});

describe('raster', () => {
  it('draws continuous lines', () => {
    const s = surf(5, 3);
    drawLine(s, 0, 0, 4, 2, R);
    expect(rows(s)).toEqual(['R....', '.RR..', '...RR']);
  });

  it('draws rect outlines and filled rects', () => {
    const s = surf(4, 4);
    drawRect(s, 3, 3, 0, 0, R);
    expect(rows(s)).toEqual(['RRRR', 'R..R', 'R..R', 'RRRR']);
    drawRect(s, 1, 1, 2, 2, B, true);
    expect(rows(s)).toEqual(['RRRR', 'RBBR', 'RBBR', 'RRRR']);
  });

  it('flood fills only the contiguous region', () => {
    const s = surf(5, 5);
    drawRect(s, 1, 1, 3, 3, R);
    expect(floodFill(s, 2, 2, B)).toBe(1);
    expect(floodFill(s, 0, 0, B)).toBe(16);
    expect(rows(s)).toEqual(['BBBBB', 'BRRRB', 'BRBRB', 'BRRRB', 'BBBBB']);
    expect(floodFill(s, 0, 0, B)).toBe(0);
  });

  it('flips and shifts', () => {
    const s = surf(3, 2);
    s.data.set([R, 0, 0, 0, 0, B]);
    flipHorizontal(s);
    expect(rows(s)).toEqual(['..R', 'B..']);
    flipVertical(s);
    expect(rows(s)).toEqual(['B..', '..R']);
    const src = s.data.slice();
    shiftInto(s, src, 1, 0);
    expect(rows(s)).toEqual(['.B.', '...']);
  });

  it('composites with alpha', () => {
    const dst = new Uint32Array([R, 0]);
    compositeOver(dst, new Uint32Array([rgbaToPixel(0, 0, 255, 128), B]), 1);
    expect(pixelToHex(dst[0])).toBe('#7f0080');
    expect(dst[1]).toBe(B);
    const dst2 = new Uint32Array([0]);
    compositeOver(dst2, new Uint32Array([B]), 0.5);
    expect(pixelToHex(dst2[0])).toBe('#0000ff80');
  });

  it('scales with nearest neighbour', () => {
    const s = surf(2, 1);
    s.data.set([R, B]);
    expect(rows(scaleNearest(s, 2))).toEqual(['RRBB', 'RRBB']);
  });
});
