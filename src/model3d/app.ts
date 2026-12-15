import { h, modal, toast } from '../shared/dom';
import { icon } from '../shared/icons';
import { requestPersistence } from '../pixel/storage';
import { addPrimitiveDialog, exportDialog, materialDialog, modelsDialog, newModelDialog, openModelFile, saveModelFile } from './dialogs';
import { ModelEditor, type ChangeKind, type GizmoMode, type Mode } from './editor';
import { createModelDoc, createObject, type ModelDoc, type Vec3 } from './model';
import { createPrimitive } from './primitives';
import { loadLastModel, saveModel } from './storage';
import { UvPanel } from './uvpanel';
import { Viewport } from './viewport';

const MODES: { id: Mode; label: string; icon: string; key: string }[] = [
  { id: 'object', label: 'Objekt', icon: 'pointer', key: '1' },
  { id: 'vertex', label: 'Punkte', icon: 'vertex', key: '2' },
  { id: 'edge', label: 'Kanten', icon: 'edge', key: '3' },
  { id: 'face', label: 'Flächen', icon: 'face', key: '4' },
];
const GIZMOS: { id: GizmoMode; label: string; icon: string; key: string }[] = [
  { id: 'translate', label: 'Verschieben', icon: 'move', key: 'g' },
  { id: 'rotate', label: 'Drehen', icon: 'rotate', key: 'r' },
  { id: 'scale', label: 'Skalieren', icon: 'scale', key: 's' },
];

function iconBtn(name: string, label: string, onclick: () => void, extra: Record<string, unknown> = {}): HTMLButtonElement {
  return h('button', { class: 'icon-btn', title: label, 'aria-label': label, onclick, ...extra }, icon(name));
}
function actBtn(name: string, label: string, onclick: () => void, extra: Record<string, unknown> = {}): HTMLButtonElement {
  return h('button', { class: 'act', title: label, onclick, ...extra }, icon(name, 20), h('span', {}, label));
}

function starterDoc(): ModelDoc {
  const doc = createModelDoc('Modell');
  doc.objects.push(createObject('Würfel', createPrimitive('cube', doc.materials[0].id), [0, 0.5, 0]));
  return doc;
}

export async function mount3dApp(root: HTMLElement): Promise<void> {
  const ed = new ModelEditor((await loadLastModel().catch(() => undefined)) ?? starterDoc());
  requestPersistence();

  /* ---------- layout ---------- */
  const canvas = h('canvas', { class: 'stage-canvas' });
  const titleBtn = h('button', { class: 'doc-title', title: 'Umbenennen' });
  const undoBtn = iconBtn('undo', 'Rückgängig (Strg+Z)', () => ed.undo());
  const redoBtn = iconBtn('redo', 'Wiederholen (Strg+Y)', () => ed.redo());
  const status = h('div', { class: 'stage-status' });
  const objectsEl = h('ul', { class: 'layers' });
  const transformEl = h('div', { class: 'transform' });
  const modeRow = h('div', { class: 'seg' });
  const gizmoRow = h('div', { class: 'seg' });
  const toggles = h('div', { class: 'toggles' });
  const actions = h('div', { class: 'actions' });
  const materialsEl = h('div', { class: 'palette' });

  const topbar = h(
    'header',
    { class: 'topbar' },
    iconBtn('menu', 'Menü', () => openMenu()),
    titleBtn,
    h('div', { class: 'grow' }),
    undoBtn,
    redoBtn,
    iconBtn('fit', 'Auswahl einpassen (F)', () => view.frame()),
    iconBtn('layers', 'Objekte', () => toggleSide()),
  );
  const side = h(
    'aside',
    { class: 'side' },
    h('div', { class: 'side-top' }, h('strong', {}, 'Eigenschaften'), h('div', { class: 'grow' }), h('button', { class: 'icon-btn side-close', 'aria-label': 'Eigenschaften schließen', onclick: () => toggleSide(false) }, '✕')),
    transformEl,
    h('div', { class: 'panel-head' }, h('h3', {}, 'Objekte'), iconBtn('plus', 'Objekt hinzufügen', () => addPrimitiveDialog(ed))),
    objectsEl,
  );
  const viewBtns = h(
    'div',
    { class: 'view-btns' },
    h('button', { class: 'chip', onclick: () => view.viewFrom('front') }, 'Vorne'),
    h('button', { class: 'chip', onclick: () => view.viewFrom('side') }, 'Seite'),
    h('button', { class: 'chip', onclick: () => view.viewFrom('top') }, 'Oben'),
  );
  const bottom = h(
    'footer',
    { class: 'bottombar model-bar' },
    h('div', { class: 'tool-row' }, modeRow, gizmoRow, toggles),
    actions,
    h(
      'div',
      { class: 'color-row' },
      materialsEl,
      iconBtn('plus', 'Neues Material', () => {
        const m = ed.addMaterial();
        materialDialog(ed, m.id);
      }),
      iconBtn('palette', 'Material bearbeiten', () => materialDialog(ed, ed.materialId)),
    ),
  );

  root.classList.add('model-app');
  root.replaceChildren(topbar, h('main', { class: 'workspace' }, h('div', { class: 'stage' }, canvas, viewBtns, status), side), bottom);
  const view = new Viewport(ed, canvas);
  function toggleSide(open = !root.classList.contains('side-open')) {
    root.classList.toggle('side-open', open);
    renderTools();
  }
  const workspace = root.querySelector('.workspace')!;

  /* ---------- UV editor ---------- */
  let uvPanel: UvPanel | null = null;
  function toggleUv(open = !uvPanel) {
    if (open && !uvPanel) {
      if (!ed.selected) return toast('Erst ein Objekt auswählen.');
      uvPanel = new UvPanel(ed, () => toggleUv(false));
      workspace.insertBefore(uvPanel.el, workspace.querySelector('.side'));
      root.classList.add('uv-open');
      if (ed.mode === 'vertex') ed.setMode('face');
    } else if (!open && uvPanel) {
      uvPanel.destroy();
      uvPanel = null;
      root.classList.remove('uv-open');
    }
    renderActions();
  }

  /* ---------- panels ---------- */
  function renderTop() {
    titleBtn.textContent = ed.doc.name;
    undoBtn.disabled = !ed.canUndo;
    redoBtn.disabled = !ed.canRedo;
  }

  function renderTools() {
    modeRow.replaceChildren(
      ...MODES.map((m) => iconBtn(m.icon, `${m.label}-Modus (${m.key})`, () => ed.setMode(m.id), { class: 'icon-btn' + (ed.mode === m.id ? ' active' : '') })),
    );
    gizmoRow.replaceChildren(
      ...GIZMOS.map((g) =>
        iconBtn(g.icon, `${g.label} (${g.key.toUpperCase()})`, () => ((ed.gizmo = g.id), ed.emit('settings')), { class: 'icon-btn' + (ed.gizmo === g.id ? ' active' : '') }),
      ),
    );
    const toggle = (name: string, label: string, on: boolean, fn: () => void) =>
      iconBtn(name, label, () => (fn(), ed.emit('settings')), { class: 'icon-btn toggle' + (on ? ' active' : ''), 'aria-pressed': String(on) });
    toggles.replaceChildren(
      h('button', { class: 'chip values-btn' + (root.classList.contains('side-open') ? ' active' : ''), title: 'Werte eingeben: Position, Drehung, Größe (N)', onclick: () => toggleSide() }, 'Werte'),
      toggle('magnet', 'Einrasten (12,5 cm / 15°)', ed.snap, () => (ed.snap = !ed.snap)),
      ed.mode === 'object' ? '' : toggle('multi', 'Mehrfachauswahl', ed.multi, () => (ed.multi = !ed.multi)),
    );
  }

  function renderActions() {
    const hasObj = !!ed.selected;
    const sel = ed.hasEditSelection();
    let items: HTMLElement[];
    if (ed.mode === 'object')
      items = [
        actBtn('plus', 'Hinzufügen', () => addPrimitiveDialog(ed), { class: 'act primary-act' }),
        actBtn('copy', 'Duplizieren', () => ed.duplicateObject(), { disabled: !hasObj }),
        actBtn('mirror', 'Spiegeln', () => ed.mirrorObject(), { disabled: !hasObj }),
        actBtn('symmetry', 'Symmetrisch', () => ed.symmetrize(), { disabled: !hasObj, title: 'Rechte Hälfte (+X) auf die linke spiegeln' }),
        actBtn('grid', 'Unterteilen', () => ed.subdivide(), { disabled: !hasObj, title: 'Alle Flächen in Vierecke teilen' }),
        actBtn('smooth', 'Glätten', () => ed.smooth(), { disabled: !hasObj }),
        actBtn('weld', 'Verschweißen', () => ed.weld(), { disabled: !hasObj, title: 'Doppelte Punkte verbinden' }),
        actBtn('uv', 'UV-Editor', () => toggleUv(), { disabled: !hasObj, class: 'act' + (uvPanel ? ' primary-act' : '') }),
        actBtn('trash', 'Löschen', () => ed.deleteObject(), { disabled: !hasObj }),
      ];
    else if (ed.mode === 'vertex')
      items = [
        actBtn('selectAll', 'Alle', () => ed.selectAll()),
        actBtn('weld', 'Verbinden', () => ed.merge(), { disabled: ed.selVerts.length < 2 }),
        actBtn('polygon', 'Fläche füllen', () => ed.fillFace(), { disabled: ed.selVerts.length < 3 }),
        actBtn('smooth', 'Glätten', () => ed.smooth(), { disabled: !sel }),
        actBtn('trash', 'Löschen', () => ed.deleteSelection(), { disabled: !sel }),
      ];
    else if (ed.mode === 'edge')
      items = [
        actBtn('selectAll', 'Alle', () => ed.selectAll()),
        actBtn('loopcut', 'Loop-Cut', () => ed.loopCut(), { disabled: !sel, class: 'act primary-act', title: 'Schnitt rund um das Objekt quer zur Kante' }),
        actBtn('plus', 'Kante teilen', () => ed.splitEdges(), { disabled: !sel }),
        actBtn('collapse', 'Zusammenfallen', () => ed.collapseEdges(), { disabled: !sel }),
        actBtn('smooth', 'Glätten', () => ed.smooth(), { disabled: !sel }),
        actBtn('trash', 'Löschen', () => ed.deleteSelection(), { disabled: !sel }),
      ];
    else
      items = [
        actBtn('selectAll', 'Alle', () => ed.selectAll()),
        actBtn('extrude', 'Extrudieren', () => ed.extrude(ed.snap ? 0.25 : 0.2), { disabled: !sel, class: 'act primary-act' }),
        actBtn('inset', 'Einrücken', () => ed.inset(0.25), { disabled: !sel }),
        actBtn('grid', 'Unterteilen', () => ed.subdivide(), { disabled: !sel }),
        actBtn('subdivide', 'Fächern', () => ed.poke(), { disabled: !sel, title: 'In Dreiecke um die Mitte teilen' }),
        actBtn('smooth', 'Glätten', () => ed.smooth(), { disabled: !sel }),
        actBtn('separate', 'Abtrennen', () => ed.separate(), { disabled: !sel, title: 'Auswahl als eigenes Objekt' }),
        actBtn('flip', 'Umdrehen', () => ed.flip()),
        actBtn('uv', 'UV-Editor', () => toggleUv(), { class: 'act' + (uvPanel ? ' primary-act' : '') }),
        actBtn('trash', 'Löschen', () => ed.deleteSelection(), { disabled: !sel }),
      ];
    actions.replaceChildren(...items);
  }

  function renderMaterials() {
    materialsEl.replaceChildren(
      ...ed.doc.materials.map((m) => {
        const sw = h('button', {
          class: 'swatch mat-swatch' + (m.id === ed.materialId ? ' active' : ''),
          style: `--c:${m.color}` + (m.texture ? `;background-image:url("${m.texture.png}")` : ''),
          title: `${m.name} – antippen: zuweisen, lange drücken: bearbeiten`,
          onclick: () => {
            if (longPressed) return;
            if (ed.selected) ed.applyMaterial(m.id);
            else ed.setMaterial(m.id);
          },
        });
        let timer = 0;
        let longPressed = false;
        sw.addEventListener('pointerdown', () => {
          longPressed = false;
          timer = window.setTimeout(() => {
            longPressed = true;
            ed.setMaterial(m.id);
            materialDialog(ed, m.id);
          }, 550);
        });
        for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) sw.addEventListener(ev, () => clearTimeout(timer));
        return sw;
      }),
    );
  }

  function renderObjects() {
    objectsEl.replaceChildren(
      ...ed.doc.objects.map((o) =>
        h(
          'li',
          { class: o.id === ed.selectedId ? 'active' : '', onclick: () => ed.selectObject(o.id) },
          iconBtn(o.visible ? 'eye' : 'eyeOff', o.visible ? 'Ausblenden' : 'Einblenden', () => ed.updateObject(o.id, { visible: !o.visible }), {
            class: 'icon-btn small' + (o.visible ? '' : ' off'),
          }),
          h('span', { class: 'grow layer-name' }, o.name),
          h('small', { class: 'count' }, String(o.mesh.faces.length)),
          iconBtn('pencil', 'Umbenennen', () => {
            const n = prompt('Objektname', o.name);
            if (n?.trim()) ed.updateObject(o.id, { name: n.trim() });
          }, { class: 'icon-btn small' }),
        ),
      ),
    );
    if (!ed.doc.objects.length) objectsEl.append(h('li', { class: 'hint', onclick: () => addPrimitiveDialog(ed) }, 'Noch leer – tippe auf + für eine Grundform.'));
    renderTransform();
  }

  function renderTransform() {
    const o = ed.selected;
    if (!o) return transformEl.replaceChildren(h('p', { class: 'hint' }, 'Wähle ein Objekt aus, um Werte einzugeben.'));
    const deg = (r: number) => Math.round(((r * 180) / Math.PI) * 10) / 10;
    const round = (v: number) => Math.round(v * 1000) / 1000;
    const row = (label: string, vals: Vec3, step: string, onSet: (axis: number, value: number) => void) =>
      h(
        'div',
        { class: 'vec-row' },
        h('span', {}, label),
        ...vals.map((v, i) => {
          const input = h('input', { type: 'number', step, value: String(round(v)), inputmode: 'decimal', class: `axis-${'xyz'[i]}`, title: 'XYZ'[i] });
          input.addEventListener('change', () => {
            const n = parseFloat(input.value.replace(',', '.'));
            if (Number.isFinite(n)) onSet(i, n);
            else input.value = String(round(v));
          });
          input.addEventListener('focus', () => input.select());
          return input;
        }),
      );
    const setVec = (key: 'position' | 'rotation' | 'scale', conv: (v: number) => number = (v) => v) => (axis: number, value: number) => {
      const next = [...o[key]] as Vec3;
      next[axis] = conv(value);
      ed.updateObject(o.id, { [key]: next });
    };
    const parts: (HTMLElement | string)[] = [
      h('div', { class: 'panel-head' }, h('h3', {}, 'Objekt'), h('small', { class: 'axis-legend' }, h('b', { class: 'x' }, 'X'), h('b', { class: 'y' }, 'Y'), h('b', { class: 'z' }, 'Z'))),
      row('Position', o.position, '0.125', setVec('position')),
      row('Drehung °', o.rotation.map(deg) as Vec3, '15', setVec('rotation', (v) => (v * Math.PI) / 180)),
      row('Skalierung', o.scale, '0.125', setVec('scale')),
      row('Maße (m)', ed.dimensions(), '0.125', (axis, v) => ed.setDimension(axis, v)),
    ];
    const flat = ed.dimensions().findIndex((d) => d < 1e-6);
    if (o.mesh.faces.length && flat >= 0)
      parts.push(h('p', { class: 'hint' }, `Flaches Teil: Bei „Maße ${'XYZ'[flat]}“ eine Zahl eingeben, um ihm diese Dicke zu geben. Skalieren geht bei 0 nicht.`));
    const b = ed.mode !== 'object' ? ed.selectionBounds() : null;
    if (b) {
      const center = [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2) as Vec3;
      const size = [0, 1, 2].map((i) => b.max[i] - b.min[i]) as Vec3;
      parts.push(
        h('div', { class: 'panel-head' }, h('h3', {}, ed.mode === 'face' ? 'Auswahl (Flächen)' : 'Auswahl (Punkte)')),
        row('Mitte', center, '0.125', (axis, v) => ed.setSelectionCenter(axis, v)),
        row('Größe (m)', size, '0.125', (axis, v) => ed.setSelectionSize(axis, v)),
        h('small', { class: 'hint' }, 'Werte der Auswahl gelten im Objekt (lokal), ohne Skalierung des Objekts.'),
      );
    } else if (ed.mode !== 'object') parts.push(h('p', { class: 'hint' }, 'Punkte oder Flächen antippen, um deren Mitte und Größe einzugeben.'));
    parts.push(
      h('small', { class: 'hint' }, `${o.mesh.verts.length} Punkte · ${o.mesh.faces.length} Flächen`),
      h('div', { class: 'row' }, h('button', { onclick: () => ed.originToCenter() }, 'Ursprung zur Mitte'), h('button', { onclick: () => ed.originToBottom() }, 'Ursprung unten')),
    );
    transformEl.replaceChildren(...parts);
  }

  function renderStatus() {
    const o = ed.selected;
    let s: string;
    if (ed.mode === 'object') s = o ? o.name : 'Objekt antippen';
    else if (ed.mode === 'edge') s = ed.selEdges.size ? `${ed.selEdges.size} Kante${ed.selEdges.size === 1 ? '' : 'n'}` : 'Kanten antippen';
    else if (ed.mode === 'vertex') s = ed.selVerts.length ? `${ed.selVerts.length} Punkt${ed.selVerts.length === 1 ? '' : 'e'}` : 'Punkte antippen';
    else s = ed.selFaces.size ? `${ed.selFaces.size} Fläche${ed.selFaces.size === 1 ? '' : 'n'}` : 'Flächen antippen';
    status.textContent = s;
  }

  ed.addEventListener('change', (e) => {
    const kind = (e as CustomEvent<ChangeKind>).detail;
    renderTop();
    renderStatus();
    renderActions();
    if (kind === 'selection') {
      view.syncOverlay();
      objectsEl.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', ed.doc.objects[i]?.id === ed.selectedId));
      renderTransform();
      return;
    }
    if (kind === 'preview') {
      view.sync();
      return;
    }
    if (kind === 'settings') {
      view.sync();
      renderTools();
      renderMaterials();
      return;
    }
    view.sync();
    renderTools();
    renderMaterials();
    renderObjects();
    scheduleSave();
  });
  ed.addEventListener('notice', (e) => toast((e as CustomEvent<string>).detail));
  titleBtn.addEventListener('click', () => {
    const n = prompt('Name des Modells', ed.doc.name);
    if (n?.trim()) ed.rename(n.trim());
  });

  /* ---------- autosave ---------- */
  let saveTimer = 0;
  const saveNow = () => saveModel(ed.doc, view.thumbnail()).catch((err) => toast('Speichern fehlgeschlagen: ' + (err as Error).message));
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => (view.gizmo.dragging ? scheduleSave() : saveNow()), 800);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow();
  });

  /* ---------- menu ---------- */
  async function replaceDoc(doc: ModelDoc | null) {
    if (!doc) return;
    await saveNow();
    ed.load(doc);
    view.frame();
    scheduleSave();
  }

  function openMenu() {
    modal<string>('Menü', (close) => {
      const item = (label: string, fn: () => unknown) => h('button', { class: 'menu-item', onclick: () => (close(label), fn()) }, label);
      return [
        h(
          'div',
          { class: 'stack' },
          item('Neues Modell …', async () => replaceDoc(await newModelDialog())),
          item('3D-Projekte …', async () => replaceDoc(await modelsDialog(ed.doc.id))),
          item('Projektdatei öffnen …', async () => {
            try {
              await replaceDoc(await openModelFile());
            } catch (e) {
              toast((e as Error).message);
            }
          }),
          item('Exportieren für Godot (GLB) …', () => exportDialog(ed)),
          item('Projektdatei speichern', () => saveModelFile(ed.doc)),
          h('hr'),
          item('Pixelart-Editor', () => (location.hash = '#/pixel')),
          h(
            'p',
            { class: 'hint' },
            'Gesten: ein Finger dreht die Ansicht, zwei Finger verschieben und zoomen. Antippen wählt aus, die farbigen Pfeile/Ringe verschieben, drehen und skalieren. ',
            'Modi: Objekt (ganze Teile), Punkte (Ecken), Kanten (Loop-Cut), Flächen (extrudieren, einrücken, Material zuweisen). Im UV-Editor legst du Flächen gezielt auf Pixel der Textur, z. B. mit „Bereich“ auf eine Kachel. Material-Farbe antippen weist sie der Auswahl zu, lange drücken bearbeitet sie. ',
            '„Werte“ öffnet die Zahlenfelder für Position, Drehung, Skalierung und Maße (wie Blenders N-Panel). Tasten: N Werte, 1–4 Modus, G/R/S Werkzeug, E Extrudieren, I Einrücken, U UV-Editor, A Alle, F Einpassen, Entf Löschen, Strg+D Duplizieren, Strg+Z / Strg+Y.',
          ),
        ),
      ];
    });
  }

  /* ---------- keyboard ---------- */
  window.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') return (e.preventDefault(), e.shiftKey ? ed.redo() : ed.undo());
    if ((e.ctrlKey || e.metaKey) && k === 'y') return (e.preventDefault(), ed.redo());
    if ((e.ctrlKey || e.metaKey) && k === 'd') return (e.preventDefault(), ed.duplicateObject());
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const mode = MODES.find((m) => m.key === k);
    const gizmo = GIZMOS.find((g) => g.key === k);
    if (mode) ed.setMode(mode.id);
    else if (gizmo) ((ed.gizmo = gizmo.id), ed.emit('settings'));
    else if (k === 'l' && ed.mode === 'edge') ed.loopCut();
    else if (k === 'tab') (e.preventDefault(), ed.setMode(ed.mode === 'object' ? 'face' : 'object'));
    else if (k === 'e') ed.extrude(0.25);
    else if (k === 'i') ed.inset(0.25);
    else if (k === 'a') ed.selectAll();
    else if (k === 'f') view.frame();
    else if (k === 'u') toggleUv();
    else if (k === 'n') toggleSide();
    else if (k === 'delete' || k === 'backspace') ed.deleteSelection();
    else if (k === 'shift') ((ed.multi = true), ed.emit('settings'));
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift' && ed.multi) ((ed.multi = false), ed.emit('settings'));
  });

  ed.emit('structure');
  view.frame();
}
