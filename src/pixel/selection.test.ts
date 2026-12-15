import { describe, expect, it } from 'vitest';
import { hexToPixel } from './color';
import { createDoc } from './document';
import { Editor } from './editor';
import { guessFrameSize, rotate90, sliceSheet, type Surface } from './raster';

const R = hexToPixel('#ff0000');
const B = hexToPixel('#0000ff');
const code = (p: number) => (p === 0 ? '.' : p === R ? 'R' : p === B ? 'B' : '?');

function setup(w: number, h: number, rows: string[]) {
  const ed = new Editor(createDoc({ width: w, height: h, palette: [R, B] }));
  const cel = ed.doc.frames[0].cels[ed.layerId];
  rows.forEach((r, y) => [...r].forEach((c, x) => (cel[y * w + x] = c === 'R' ? R : c === 'B' ? B : 0)));
  const view = () => {
    const c = ed.doc.frames[ed.frameIndex].cels[ed.layerId];
    return Array.from({ length: h }, (_, y) => Array.from(c.subarray(y * w, (y + 1) * w), code).join(''));
  };
  return { ed, view };
}

function drag(ed: Editor, x0: number, y0: number, x1: number, y1: number) {
  ed.startStroke(x0, y0);
  ed.moveStroke(x1, y1);
  ed.endStroke();
}

describe('selection tool', () => {
  it('selects with a marquee and drags the selected pixels', () => {
    const { ed, view } = setup(4, 3, ['RB..', 'B...', '....']);
    ed.setTool('select');
    drag(ed, 0, 0, 1, 1);
    expect(ed.selection).toEqual({ x: 0, y: 0, w: 2, h: 2 });
    drag(ed, 0, 0, 2, 1);
    expect(view()).toEqual(['....', '..RB', '..B.']);
    expect(ed.selection).toEqual({ x: 2, y: 1, w: 2, h: 2 });
    ed.undo();
    expect(view()).toEqual(['RB..', 'B...', '....']);
    expect(ed.selection).toEqual({ x: 0, y: 0, w: 2, h: 2 });
  });

  it('a tap outside clears the selection', () => {
    const { ed } = setup(3, 3, ['...', '...', '...']);
    ed.setTool('select');
    drag(ed, 0, 0, 1, 1);
    ed.startStroke(2, 2);
    ed.endStroke();
    expect(ed.selection).toBeNull();
    expect(ed.canUndo).toBe(false);
  });

  it('copies and pastes across frames', () => {
    const { ed, view } = setup(3, 2, ['RB.', '...']);
    ed.setTool('select');
    drag(ed, 0, 0, 1, 0);
    expect(ed.copy()).toBe(true);
    ed.addFrame(false);
    ed.deselect();
    ed.paste();
    expect(view()).toEqual(['RB.', '...']);
    expect(ed.selection).toEqual({ x: 0, y: 0, w: 2, h: 1 });
    // dragging the pasted pixels moves them
    drag(ed, 0, 0, 1, 1);
    expect(view()).toEqual(['...', '.RB']);
  });

  it('cut removes, delete clears, and rotate/flip transform the selection', () => {
    const { ed, view } = setup(3, 3, ['RB.', '...', '...']);
    ed.selection = { x: 0, y: 0, w: 2, h: 1 };
    ed.flip('h');
    expect(view()).toEqual(['BR.', '...', '...']);
    ed.rotateSelection();
    // 2×1 becomes 1×2, centred on the old rect
    expect(view()).toEqual(['B..', 'R..', '...']);
    expect(ed.selection).toEqual({ x: 0, y: 0, w: 1, h: 2 });
    expect(ed.cut()).toBe(true);
    expect(view()).toEqual(['...', '...', '...']);
    expect(ed.clipboard?.width).toBe(1);
  });
});

describe('region helpers', () => {
  it('rotates 90° both ways', () => {
    const s: Surface = { data: new Uint32Array([R, B, 0, 0, 0, 0]), width: 3, height: 2 };
    const cw = rotate90(s, true);
    expect([cw.width, cw.height]).toEqual([2, 3]);
    expect(Array.from(cw.data, code).join('')).toEqual('.R.B..');
    const back = rotate90(cw, false);
    expect(Array.from(back.data)).toEqual(Array.from(s.data));
  });

  it('slices spritesheets, skipping empty cells and honouring gaps', () => {
    const sheet: Surface = { data: new Uint32Array(5 * 2), width: 5, height: 2 };
    sheet.data[0] = R; // frame 1 at x=0
    sheet.data[3] = B; // frame 2 at x=3 (gap 1)
    const frames = sliceSheet(sheet, 2, 2, { gap: 1 });
    expect(frames.length).toBe(2);
    expect(frames[1].data[0]).toBe(B);
    expect(sliceSheet(sheet, 2, 2, { gap: 1, skipEmpty: false }).length).toBe(2);
    expect(sliceSheet({ data: new Uint32Array(8), width: 4, height: 2 }, 2, 2, { skipEmpty: false }).length).toBe(2);
    expect(guessFrameSize(64, 16)).toEqual({ w: 16, h: 16 });
    expect(guessFrameSize(16, 48)).toEqual({ w: 16, h: 16 });
    expect(guessFrameSize(30, 20)).toEqual({ w: 30, h: 20 });
  });
});
