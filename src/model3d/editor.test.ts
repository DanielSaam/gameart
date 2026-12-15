import { describe, expect, it } from 'vitest';
import { ModelEditor } from './editor';
import { createModelDoc, deserializeModel, serializeModel } from './model';

describe('ModelEditor', () => {
  it('adds, edits and undoes', () => {
    const ed = new ModelEditor(createModelDoc());
    ed.addPrimitive('cube');
    expect(ed.doc.objects).toHaveLength(1);
    expect(ed.selected?.position[1]).toBeCloseTo(0.5); // stands on the ground
    ed.setMode('face');
    ed.tapFace(0);
    ed.extrude(0.5);
    expect(ed.selected!.mesh.faces).toHaveLength(10);
    ed.undo();
    expect(ed.selected!.mesh.faces).toHaveLength(6);
    ed.redo();
    expect(ed.selected!.mesh.faces).toHaveLength(10);
  });

  it('assigns materials to selected faces only and reassigns on delete', () => {
    const ed = new ModelEditor(createModelDoc());
    ed.addPrimitive('cube');
    const red = ed.addMaterial();
    ed.setMode('face');
    ed.tapFace(2);
    ed.applyMaterial(red.id);
    expect(ed.selected!.mesh.faces.filter((f) => f.m === red.id)).toHaveLength(1);
    ed.deleteMaterial(red.id);
    expect(ed.selected!.mesh.faces.every((f) => f.m === ed.doc.materials[0].id)).toBe(true);
  });

  it('reports errors as notices and keeps the document unchanged', () => {
    const ed = new ModelEditor(createModelDoc());
    ed.addPrimitive('cube');
    const notices: string[] = [];
    ed.addEventListener('notice', (e) => notices.push((e as CustomEvent<string>).detail));
    ed.extrude();
    expect(notices).toHaveLength(1);
    expect(ed.selected!.mesh.faces).toHaveLength(6);
  });

  it('round-trips project files', () => {
    const ed = new ModelEditor(createModelDoc('Haus'));
    ed.addPrimitive('wedge');
    const back = deserializeModel(serializeModel(ed.doc));
    expect(back).toEqual(ed.doc);
    expect(() => deserializeModel('{"format":"x"}')).toThrow();
  });

  it('sets object dimensions and selection center/size numerically', () => {
    const ed = new ModelEditor(createModelDoc());
    ed.addPrimitive('cube');
    ed.setDimension(0, 3);
    expect(ed.selected!.scale[0]).toBeCloseTo(3);
    expect(ed.dimensions()[0]).toBeCloseTo(3);
    ed.setMode('vertex');
    ed.selectAll();
    ed.setSelectionCenter(1, 2);
    const b = ed.selectionBounds()!;
    expect((b.min[1] + b.max[1]) / 2).toBeCloseTo(2);
    ed.setSelectionSize(2, 0.5);
    const b2 = ed.selectionBounds()!;
    expect(b2.max[2] - b2.min[2]).toBeCloseTo(0.5);
    ed.undo();
    expect(ed.selectionBounds()!.max[2] - ed.selectionBounds()!.min[2]).toBeCloseTo(1);
  });

  it('supports edge mode with loop cut and mode switching', () => {
    const ed = new ModelEditor(createModelDoc());
    ed.addPrimitive('cube');
    ed.setMode('edge');
    ed.tapEdge('0,1');
    ed.loopCut();
    expect(ed.selected!.mesh.faces).toHaveLength(10);
    expect(ed.selEdges.size).toBe(4);
    ed.setMode('vertex');
    expect(ed.selVerts).toHaveLength(4);
    ed.setMode('face');
    ed.tapFace(0);
    ed.separate();
    expect(ed.doc.objects).toHaveLength(2);
  });
});
