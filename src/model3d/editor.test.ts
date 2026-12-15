import { describe, expect, it } from 'vitest';
import { Euler, Vector3 } from 'three';
import { ModelEditor, toParentSpace } from './editor';
import { meshBounds } from './meshops';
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

  it('matches Three.js rotation and scale when converting to parent space', () => {
    const o = { rotation: [0.3, -1.1, 2.2] as [number, number, number], scale: [2, 0.5, 1.5] as [number, number, number] };
    const v = new Vector3(0.4, -0.7, 1.2).multiply(new Vector3(...o.scale)).applyEuler(new Euler(...o.rotation));
    const mine = toParentSpace(o, [0.4, -0.7, 1.2]);
    expect(mine[0]).toBeCloseTo(v.x);
    expect(mine[1]).toBeCloseTo(v.y);
    expect(mine[2]).toBeCloseTo(v.z);
  });

  it('gives a separated part its own centered origin and lets a flat part get thickness', () => {
    const ed = new ModelEditor(createModelDoc());
    ed.addPrimitive('cube');
    ed.setDimension(0, 2); // scaled cube, origin at its center (y = 0.5)
    ed.setMode('face');
    const top = ed.selected!.mesh.faces.findIndex((f) => f.v.every((v) => ed.selected!.mesh.verts[v][1] > 0.4));
    ed.tapFace(top);
    ed.separate();
    const part = ed.selected!;
    expect(part.position[1]).toBeCloseTo(1); // top face of the 1 m cube standing on the ground
    const b = meshBounds(part.mesh);
    expect(b.min[1]).toBeCloseTo(0);
    expect(b.max[0]).toBeCloseTo(0.5);
    expect(ed.dimensions()[1]).toBeCloseTo(0);
    ed.setDimension(1, 0.25);
    expect(ed.dimensions()[1]).toBeCloseTo(0.25);
    expect(part.mesh.faces).toHaveLength(6);
    expect(meshBounds(part.mesh).min[1]).toBeCloseTo(0); // grows upward
  });
});
