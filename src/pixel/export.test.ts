import { describe, expect, it } from 'vitest';
import { hexToPixel } from './color';
import { createDoc, deserializeDoc, serializeDoc } from './document';
import { Editor } from './editor';
import { buildSpritesheet, godotSpriteFrames, safeName, sheetLayout } from './export';

const R = hexToPixel('#ff0000');

describe('spritesheet', () => {
  it('lays out a strip by default and grids with columns', () => {
    const strip = sheetLayout(4, 16, 8);
    expect([strip.columns, strip.rows, strip.width, strip.height]).toEqual([4, 1, 64, 8]);
    const grid = sheetLayout(5, 16, 16, 2);
    expect([grid.columns, grid.rows, grid.width, grid.height]).toEqual([2, 3, 32, 48]);
    expect(grid.positions[3]).toEqual({ x: 16, y: 16 });
  });

  it('builds a sheet from frames, honouring visibility and scale', () => {
    const doc = createDoc({ width: 2, height: 1, palette: [R] });
    const ed = new Editor(doc);
    ed.setColor(R);
    ed.startStroke(0, 0);
    ed.endStroke();
    ed.addFrame(false);
    ed.startStroke(1, 0);
    ed.endStroke();
    const { sheet, layout } = buildSpritesheet(ed.doc, { scale: 2 });
    expect(layout.width).toBe(8);
    expect(Array.from(sheet.data.subarray(0, 8), (p) => (p ? 1 : 0))).toEqual([1, 1, 0, 0, 0, 0, 1, 1]);
  });

  it('writes a Godot 4 SpriteFrames resource', () => {
    const tres = godotSpriteFrames({ texturePath: 'hero_sheet.png', layout: sheetLayout(2, 16, 16), fps: 8 });
    expect(tres).toContain('[gd_resource type="SpriteFrames" load_steps=4 format=3]');
    expect(tres).toContain('path="hero_sheet.png"');
    expect(tres).toContain('region = Rect2(16, 0, 16, 16)');
    expect(tres).toContain('"name": &"default"');
    expect(tres).toContain('"speed": 8.0');
  });

  it('makes safe file names', () => {
    expect(safeName(' Held läuft! ')).toBe('Held_läuft');
    expect(safeName('***')).toBe('sprite');
  });
});

describe('document + editor', () => {
  it('serializes and deserializes losslessly', () => {
    const ed = new Editor(createDoc({ name: 'Test', width: 3, height: 2, palette: [R] }));
    ed.setColor(R);
    ed.startStroke(2, 1);
    ed.endStroke();
    ed.addLayer();
    ed.addFrame(true);
    const back = deserializeDoc(serializeDoc(ed.doc));
    expect(back.name).toBe('Test');
    expect(back.layers.length).toBe(2);
    expect(back.frames.length).toBe(2);
    expect(back.frames[1].cels[back.layers[0].id][5]).toBe(R);
  });

  it('undo/redo restores pixels without touching snapshots', () => {
    const ed = new Editor(createDoc({ width: 4, height: 1, palette: [R] }));
    ed.setColor(R);
    ed.startStroke(0, 0);
    ed.moveStroke(3, 0);
    ed.endStroke();
    const cel = () => Array.from(ed.doc.frames[0].cels[ed.layerId]);
    expect(cel()).toEqual([R, R, R, R]);
    ed.tool = 'eraser';
    ed.startStroke(1, 0);
    ed.endStroke();
    expect(cel()).toEqual([R, 0, R, R]);
    ed.undo();
    expect(cel()).toEqual([R, R, R, R]);
    ed.undo();
    expect(cel()).toEqual([0, 0, 0, 0]);
    ed.redo();
    ed.redo();
    expect(cel()).toEqual([R, 0, R, R]);
  });

  it('restores a saved history after reload', () => {
    const ed = new Editor(createDoc({ width: 2, height: 1, palette: [R] }));
    ed.setColor(R);
    ed.startStroke(0, 0);
    ed.endStroke();
    // simulate persisting doc + history in one record and loading it again
    const saved = structuredClone({ doc: ed.doc, history: ed.history });
    const ed2 = new Editor(saved.doc);
    ed2.load(saved.doc, saved.history);
    expect(ed2.canUndo).toBe(true);
    ed2.startStroke(1, 0);
    ed2.endStroke();
    ed2.undo();
    ed2.undo();
    expect(Array.from(ed2.doc.frames[0].cels[ed2.layerId])).toEqual([0, 0]);
    ed2.redo();
    expect(Array.from(ed2.doc.frames[0].cels[ed2.layerId])).toEqual([R, 0]);
  });

  it('cancelStroke leaves no trace (two-finger gesture)', () => {
    const ed = new Editor(createDoc({ width: 2, height: 1, palette: [R] }));
    ed.setColor(R);
    ed.startStroke(0, 0);
    ed.cancelStroke();
    expect(Array.from(ed.doc.frames[0].cels[ed.layerId])).toEqual([0, 0]);
    expect(ed.canUndo).toBe(false);
  });

  it('mirror mode paints symmetric pixels', () => {
    const ed = new Editor(createDoc({ width: 5, height: 1, palette: [R] }));
    ed.setColor(R);
    ed.mirrorX = true;
    ed.startStroke(0, 0);
    ed.endStroke();
    expect(Array.from(ed.doc.frames[0].cels[ed.layerId]).map((p) => (p ? 1 : 0))).toEqual([1, 0, 0, 0, 1]);
  });

  it('merges layers down and resizes', () => {
    const ed = new Editor(createDoc({ width: 2, height: 2, palette: [R] }));
    ed.setColor(R);
    ed.addLayer();
    ed.startStroke(1, 1);
    ed.endStroke();
    ed.mergeLayerDown();
    expect(ed.doc.layers.length).toBe(1);
    expect(ed.doc.frames[0].cels[ed.layerId][3]).toBe(R);
    ed.resize(4, 4, 0, 0);
    expect(ed.doc.frames[0].cels[ed.layerId][1 * 4 + 1]).toBe(R);
  });
});
