import { describe, expect, it } from 'vitest';
import { faceNormal } from './meshops';
import { createPrimitive } from './primitives';
import { fitUVs, flipUVs, rotateUVs, scaleUVs, snapUVs, translateUVs, uvBounds, uvPoints } from './uvedit';

const cube = () => createPrimitive('cube', 'm');

describe('UV editing', () => {
  it('groups shared corners of connected faces into one point', () => {
    const m = createPrimitive('plane', 'm');
    expect(uvPoints(m, [0])).toHaveLength(4);
    // two cube faces share 2 vertices, but box UVs differ per face, so corners stay separate
    expect(uvPoints(cube(), [0, 1]).length).toBe(8);
  });

  it('fits each face separately onto one tile of an atlas', () => {
    const m = cube();
    const tile = { u0: 0.25, v0: 0.5, u1: 0.5, v1: 0.75 };
    fitUVs(m, [0, 1, 2, 3, 4, 5], tile, true);
    for (let f = 0; f < 6; f++) expect(uvBounds(m, [f])).toEqual(tile);
  });

  it('fits faces together as one island', () => {
    const m = cube();
    const top = m.faces.findIndex((f) => faceNormal(m, f)[1] > 0.9);
    const side = m.faces.findIndex((f) => faceNormal(m, f)[0] > 0.9);
    translateUVs(m, [side], 1, 0);
    fitUVs(m, [top, side], { u0: 0, v0: 0, u1: 1, v1: 0.5 });
    expect(uvBounds(m, [top, side])).toEqual({ u0: 0, v0: 0, u1: 1, v1: 0.5 });
    expect(uvBounds(m, [top]).u1).toBeCloseTo(0.5);
  });

  it('rotates, flips and scales around the island center', () => {
    const m = createPrimitive('plane', 'm');
    fitUVs(m, [0], { u0: 0, v0: 0, u1: 0.5, v1: 0.25 });
    rotateUVs(m, [0], 1);
    const b = uvBounds(m, [0]);
    expect(b.u1 - b.u0).toBeCloseTo(0.25);
    expect(b.v1 - b.v0).toBeCloseTo(0.5);
    const before = m.faces[0].uv.map((x) => [...x]);
    rotateUVs(m, [0], 4);
    m.faces[0].uv.forEach((uv, i) => (expect(uv[0]).toBeCloseTo(before[i][0]), expect(uv[1]).toBeCloseTo(before[i][1])));
    flipUVs(m, [0], 'u');
    flipUVs(m, [0], 'u');
    m.faces[0].uv.forEach((uv, i) => expect(uv[0]).toBeCloseTo(before[i][0]));
    scaleUVs(m, [0], 2);
    const b2 = uvBounds(m, [0]);
    expect(b2.v1 - b2.v0).toBeCloseTo(1);
  });

  it('snaps UVs to the pixel grid', () => {
    const m = createPrimitive('plane', 'm');
    translateUVs(m, [0], 0.013, -0.02);
    snapUVs(m, [0], 16, 16);
    for (const [u, v] of m.faces[0].uv) {
      expect((u * 16) % 1).toBeCloseTo(0);
      expect(Math.abs((v * 16) % 1)).toBeCloseTo(0);
    }
  });
});
