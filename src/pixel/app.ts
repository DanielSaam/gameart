import { h, modal, toast } from '../shared/dom';
import { icon } from '../shared/icons';
import { hexToPixel, pixelToHex } from './color';
import { createDoc, MAX_SIZE, type PixelDoc } from './document';
import { Editor, type ChangeKind, type Tool } from './editor';
import { compositeFrame, imageFileToSurface, surfaceToCanvas } from './export';
import { pickFile } from '../shared/files';
import { exportDialog, importSheetDialog, newDocDialog, openFile, paletteDialog, projectsDialog, resizeDialog, saveProjectFile } from './dialogs';
import { PALETTE_PRESETS, presetToPixels } from './palettes';
import { scaleNearest } from './raster';
import { loadLastProject, requestPersistence, saveProject, type LoadedProject } from './storage';
import { CanvasView } from './view';

const TOOLS: { id: Tool; label: string; key: string }[] = [
  { id: 'pencil', label: 'Stift', key: 'b' },
  { id: 'eraser', label: 'Radierer', key: 'e' },
  { id: 'fill', label: 'Füllen', key: 'g' },
  { id: 'picker', label: 'Pipette', key: 'i' },
  { id: 'line', label: 'Linie', key: 'l' },
  { id: 'rect', label: 'Rechteck', key: 'u' },
  { id: 'move', label: 'Verschieben', key: 'm' },
  { id: 'select', label: 'Auswahl', key: 's' },
];

function iconBtn(name: string, label: string, onclick: () => void, extra: Record<string, unknown> = {}): HTMLButtonElement {
  return h('button', { class: 'icon-btn', title: label, 'aria-label': label, onclick, ...extra }, icon(name));
}

export async function mountPixelApp(root: HTMLElement): Promise<void> {
  const last = await loadLastProject().catch(() => undefined);
  const ed = new Editor(last?.doc ?? createDoc({ name: 'Sprite', width: 32, height: 32, palette: presetToPixels(PALETTE_PRESETS[0]) }));
  if (last) ed.load(last.doc, last.history);
  requestPersistence();

  /* ---------- layout ---------- */
  const canvas = h('canvas', { class: 'stage-canvas' });
  const titleBtn = h('button', { class: 'doc-title', title: 'Umbenennen' });
  const undoBtn = iconBtn('undo', 'Rückgängig (Strg+Z)', () => ed.undo());
  const redoBtn = iconBtn('redo', 'Wiederholen (Strg+Y)', () => ed.redo());
  const playBtn = iconBtn('play', 'Abspielen (Leertaste)', () => togglePlay());
  const sideBtn = iconBtn('layers', 'Ebenen', () => root.classList.toggle('side-open'));
  const toolbar = h('div', { class: 'tools' });
  const paletteEl = h('div', { class: 'palette' });
  const colorInput = h('input', { type: 'color', class: 'color-input', title: 'Farbe wählen' });
  const layersEl = h('ul', { class: 'layers' });
  const framesEl = h('div', { class: 'frames' });
  const fpsInput = h('input', { type: 'number', min: '1', max: '60', class: 'fps', title: 'Bilder pro Sekunde' });

  const selBar = h('div', { class: 'sel-bar' });
  const menuBtn = iconBtn('menu', 'Menü', () => openMenu());
  const topbar = h(
    'header',
    { class: 'topbar' },
    menuBtn,
    titleBtn,
    h('div', { class: 'grow' }),
    undoBtn,
    redoBtn,
    iconBtn('fit', 'Einpassen', () => view.fit()),
    sideBtn,
  );

  const side = h(
    'aside',
    { class: 'side' },
    h('div', { class: 'panel-head' }, h('h3', {}, 'Ebenen'), iconBtn('plus', 'Neue Ebene', () => ed.addLayer())),
    layersEl,
    h(
      'div',
      { class: 'panel-actions' },
      iconBtn('up', 'Ebene nach oben', () => ed.moveLayer(1)),
      iconBtn('down', 'Ebene nach unten', () => ed.moveLayer(-1)),
      iconBtn('copy', 'Ebene duplizieren', () => ed.duplicateLayer()),
      iconBtn('merge', 'Mit Ebene darunter zusammenführen', () => ed.mergeLayerDown()),
      iconBtn('trash', 'Ebene löschen', () => ed.deleteLayer()),
    ),
  );

  const timeline = h(
    'div',
    { class: 'timeline' },
    playBtn,
    framesEl,
    h(
      'div',
      { class: 'frame-actions' },
      iconBtn('plus', 'Neuer Frame', () => ed.addFrame(false)),
      iconBtn('copy', 'Frame duplizieren', () => ed.addFrame(true)),
      iconBtn('left', 'Frame nach links', () => ed.moveFrame(-1)),
      iconBtn('right', 'Frame nach rechts', () => ed.moveFrame(1)),
      iconBtn('trash', 'Frame löschen', () => ed.deleteFrame()),
      h('label', { class: 'fps-label' }, fpsInput, 'fps'),
    ),
  );

  const toggles = h('div', { class: 'toggles' });
  const bottom = h(
    'footer',
    { class: 'bottombar' },
    h('div', { class: 'tool-row' }, toolbar, toggles),
    h('div', { class: 'color-row' }, h('label', { class: 'current-color', title: 'Aktuelle Farbe' }, colorInput), paletteEl, iconBtn('plus', 'Farbe zur Palette hinzufügen', () => ed.addToPalette(ed.color)), iconBtn('menu', 'Palette verwalten', () => paletteDialog(ed))),
  );

  root.classList.add('pixel-app');
  root.replaceChildren(topbar, h('main', { class: 'workspace' }, h('div', { class: 'stage' }, canvas, selBar), side), timeline, bottom);
  const view = new CanvasView(ed, canvas);

  /* ---------- rendering of panels ---------- */
  function renderSelBar() {
    const show = ed.tool === 'select' || !!ed.selection;
    selBar.hidden = !show;
    if (!show) return;
    const has = !!ed.selection;
    selBar.replaceChildren(
      iconBtn('selectAll', 'Alles auswählen (Strg+A)', () => ed.selectAll()),
      iconBtn('copy', 'Kopieren (Strg+C)', () => copy()),
      iconBtn('cut', 'Ausschneiden (Strg+X)', () => ed.cut() || toast('Auswahl ist leer.'), { disabled: !has }),
      iconBtn('paste', 'Einfügen (Strg+V)', () => ed.paste(), { disabled: !ed.clipboard }),
      iconBtn('rotateCw', 'Drehen 90° (R)', () => ed.rotateSelection(), { disabled: !has }),
      iconBtn('flip', 'Horizontal spiegeln', () => ed.flip('h'), { disabled: !has }),
      iconBtn('flipV', 'Vertikal spiegeln', () => ed.flip('v'), { disabled: !has }),
      iconBtn('trash', 'Auswahl leeren (Entf)', () => ed.deleteSelection(), { disabled: !has }),
      iconBtn('close', 'Auswahl aufheben (Esc)', () => ed.deselect(), { disabled: !has }),
    );
  }

  function copy() {
    if (ed.copy()) toast(ed.selection ? 'Auswahl kopiert.' : 'Ebene kopiert.');
    else toast('Nichts zu kopieren.');
  }

  async function pasteImage() {
    const file = await pickFile('image/png,image/gif,image/webp,image/jpeg');
    if (!file) return;
    try {
      const img = await imageFileToSurface(file, MAX_SIZE);
      ed.paste(img);
      if (img.width > ed.doc.width || img.height > ed.doc.height) toast('Das Bild ist größer als die Leinwand und wurde abgeschnitten.');
    } catch (e) {
      toast((e as Error).message);
    }
  }

  function renderTools() {
    toolbar.replaceChildren(
      ...TOOLS.map((t) =>
        iconBtn(t.id, `${t.label} (${t.key.toUpperCase()})`, () => ed.setTool(t.id), { class: 'icon-btn tool' + (ed.tool === t.id ? ' active' : '') }),
      ),
    );
    const toggle = (name: string, label: string, on: boolean, fn: () => void) =>
      iconBtn(name, label, () => {
        fn();
        ed.emit('settings');
      }, { class: 'icon-btn toggle' + (on ? ' active' : ''), 'aria-pressed': String(on) });
    toggles.replaceChildren(
      ed.tool === 'rect' ? h('button', { class: 'chip' + (ed.filledRect ? ' active' : ''), onclick: () => ((ed.filledRect = !ed.filledRect), ed.emit('settings')) }, ed.filledRect ? 'gefüllt' : 'Rahmen') : '',
      toggle('mirror', 'Spiegeln (symmetrisch zeichnen)', ed.mirrorX, () => (ed.mirrorX = !ed.mirrorX)),
      toggle('onion', 'Zwiebelschicht (vorheriger Frame)', ed.onionSkin, () => (ed.onionSkin = !ed.onionSkin)),
      toggle('grid', 'Gitter', ed.showGrid, () => (ed.showGrid = !ed.showGrid)),
    );
  }

  function renderPalette() {
    colorInput.value = pixelToHex(ed.color).slice(0, 7);
    (colorInput.parentElement as HTMLElement).style.setProperty('--c', pixelToHex(ed.color));
    paletteEl.replaceChildren(
      ...ed.doc.palette.map((p) => {
        const sw = h('button', {
          class: 'swatch' + (p === ed.color ? ' active' : ''),
          style: `--c:${pixelToHex(p)}`,
          title: pixelToHex(p) + ' (lange drücken zum Entfernen)',
          onclick: () => ed.setColor(p),
        });
        let timer = 0;
        sw.addEventListener('pointerdown', () => {
          timer = window.setTimeout(() => {
            if (confirm(`Farbe ${pixelToHex(p)} aus der Palette entfernen?`)) ed.removeFromPalette(p);
          }, 600);
        });
        for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) sw.addEventListener(ev, () => clearTimeout(timer));
        return sw;
      }),
    );
  }

  function renderLayers() {
    layersEl.replaceChildren(
      ...[...ed.doc.layers].reverse().map((l) =>
        h(
          'li',
          { class: l.id === ed.layerId ? 'active' : '', onclick: () => ed.selectLayer(l.id) },
          iconBtn(l.visible ? 'eye' : 'eyeOff', l.visible ? 'Ausblenden' : 'Einblenden', () => ed.updateLayer(l.id, { visible: !l.visible }), {
            class: 'icon-btn small' + (l.visible ? '' : ' off'),
          }),
          h(
            'span',
            {
              class: 'grow layer-name',
              ondblclick: () => {
                const n = prompt('Ebenenname', l.name);
                if (n) ed.updateLayer(l.id, { name: n });
              },
            },
            l.name,
          ),
          h('input', {
            type: 'range',
            min: '0',
            max: '100',
            value: String(Math.round(l.opacity * 100)),
            title: 'Deckkraft',
            class: 'opacity',
            onclick: (e: Event) => e.stopPropagation(),
            onchange: (e: Event) => ed.updateLayer(l.id, { opacity: +(e.target as HTMLInputElement).value / 100 }),
          }),
        ),
      ),
    );
  }

  const thumbs: HTMLCanvasElement[] = [];
  function drawThumb(i: number) {
    const c = thumbs[i];
    if (!c) return;
    const s = compositeFrame(ed.doc, i);
    const factor = Math.max(1, Math.floor(48 / Math.max(ed.doc.width, ed.doc.height)));
    const src = surfaceToCanvas(scaleNearest(s, factor));
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d')!.drawImage(src, 0, 0);
  }

  function renderFrames() {
    thumbs.length = 0;
    framesEl.replaceChildren(
      ...ed.doc.frames.map((_, i) => {
        const c = h('canvas', { class: 'pixelated' });
        thumbs[i] = c;
        drawThumb(i);
        return h('button', { class: 'frame' + (i === ed.frameIndex ? ' active' : ''), onclick: () => ed.selectFrame(i), title: `Frame ${i + 1}` }, c, h('span', {}, String(i + 1)));
      }),
    );
    framesEl.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (document.activeElement !== fpsInput) fpsInput.value = String(ed.doc.fps);
  }

  function renderTop() {
    titleBtn.textContent = `${ed.doc.name} · ${ed.doc.width}×${ed.doc.height}`;
    undoBtn.disabled = !ed.canUndo;
    redoBtn.disabled = !ed.canRedo;
    playBtn.replaceChildren(icon(playing ? 'pause' : 'play'));
  }

  let thumbRaf = 0;
  ed.addEventListener('change', (e) => {
    const kind = (e as CustomEvent<ChangeKind>).detail;
    renderTop();
    renderSelBar();
    if (kind === 'pixels') {
      // during strokes only refresh the current frame thumbnail, throttled
      if (!thumbRaf) thumbRaf = requestAnimationFrame(() => ((thumbRaf = 0), drawThumb(ed.frameIndex)));
    } else if (kind === 'selection') {
      if (!playing) renderLayers();
      framesEl.querySelectorAll('.frame').forEach((el, i) => el.classList.toggle('active', i === ed.frameIndex));
      framesEl.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else {
      renderTools();
      renderPalette();
      renderLayers();
      renderFrames();
    }
    if (kind !== 'selection') scheduleSave();
  });
  ed.addEventListener('notice', (e) => toast((e as CustomEvent<string>).detail));

  colorInput.addEventListener('input', () => ed.setColor(hexToPixel(colorInput.value)));
  fpsInput.addEventListener('change', () => ed.setFps(+fpsInput.value));
  titleBtn.addEventListener('click', () => {
    const n = prompt('Name des Bildes', ed.doc.name);
    if (n) ed.rename(n);
  });

  /* ---------- playback ---------- */
  let playing = false;
  let playTimer = 0;
  function togglePlay(force?: boolean) {
    playing = force ?? !playing;
    clearTimeout(playTimer);
    const step = () => {
      if (!playing) return;
      ed.selectFrame((ed.frameIndex + 1) % ed.doc.frames.length);
      playTimer = window.setTimeout(step, 1000 / ed.doc.fps);
    };
    if (playing && ed.doc.frames.length > 1) playTimer = window.setTimeout(step, 1000 / ed.doc.fps);
    else playing = false;
    renderTop();
    if (!playing) renderLayers();
  }
  canvas.addEventListener('interact', () => playing && togglePlay(false));

  /* ---------- autosave ---------- */
  let saveTimer = 0;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      if (ed.isStroking) return scheduleSave();
      saveProject(ed.doc, ed.history).catch((err) => toast('Speichern fehlgeschlagen: ' + (err as Error).message));
    }, 700);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveProject(ed.doc, ed.history).catch(() => {});
  });

  /* ---------- menu ---------- */
  async function replaceDoc(next: PixelDoc | LoadedProject | null) {
    if (!next) return;
    const { doc, history } = 'doc' in next ? next : { doc: next, history: undefined };
    togglePlay(false);
    await saveProject(ed.doc, ed.history).catch(() => {});
    ed.load(doc, history);
    view.fit();
    scheduleSave();
  }

  function openMenu() {
    modal<string>('Menü', (close) => {
      const item = (label: string, fn: () => unknown) => h('button', { class: 'menu-item', onclick: () => (close(label), fn()) }, label);
      return [
        h(
          'div',
          { class: 'stack' },
          item('Neues Bild …', async () => replaceDoc(await newDocDialog())),
          item('Projekte …', async () => replaceDoc(await projectsDialog(ed.doc.id))),
          item('Datei öffnen (Projekt oder PNG) …', async () => {
            try {
              await replaceDoc(await openFile());
            } catch (e) {
              toast((e as Error).message);
            }
          }),
          item('Spritesheet importieren …', async () => {
            try {
              await replaceDoc(await importSheetDialog());
            } catch (e) {
              toast((e as Error).message);
            }
          }),
          item('Bild einfügen (PNG in aktuelle Ebene) …', () => pasteImage()),
          item('Exportieren (PNG / Spritesheet / Godot) …', () => exportDialog(ed)),
          item('Projektdatei speichern', () => saveProjectFile(ed.doc)),
          h('hr'),
          item('Bildgröße ändern …', () => resizeDialog(ed)),
          item(ed.selection ? 'Auswahl horizontal spiegeln' : 'Ebene horizontal spiegeln', () => ed.flip('h')),
          item(ed.selection ? 'Auswahl vertikal spiegeln' : 'Ebene vertikal spiegeln', () => ed.flip('v')),
          item(ed.selection ? 'Auswahl um 90° drehen' : 'Ebene um 90° drehen', () => ed.rotateSelection()),
          item('Ebene in diesem Frame leeren', () => ed.clearCel()),
          item('Palette …', () => paletteDialog(ed)),
          h('hr'),
          item('3D-Modellierung', () => (location.hash = '#/3d')),
          h(
            'p',
            { class: 'hint' },
            'Tipps: Ein Finger zeichnet, zwei Finger verschieben und zoomen. Am Rechner: Mausrad zoomt, rechte Maustaste verschiebt. ',
            'Tasten: B Stift, E Radierer, G Füllen, I Pipette, L Linie, U Rechteck, M Verschieben, S Auswahl (in die Auswahl tippen und ziehen verschiebt sie), R Drehen, Strg+C / X / V, Entf, Esc, X Spiegel-Modus, Strg+Z / Strg+Y, Leertaste abspielen, ←/→ Frames.',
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
    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) ed.redo();
      else ed.undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && k === 'y') {
      e.preventDefault();
      ed.redo();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (k === 'c') (e.preventDefault(), copy());
      else if (k === 'x') (e.preventDefault(), ed.cut());
      else if (k === 'v') (e.preventDefault(), ed.paste());
      else if (k === 'a') (e.preventDefault(), ed.setTool('select'), ed.selectAll());
      return;
    }
    if (e.altKey) return;
    if (k === 'escape') return ed.deselect();
    if (k === 'delete' || k === 'backspace') return ed.deleteSelection();
    if (k === 'r') return ed.rotateSelection();
    const tool = TOOLS.find((x) => x.key === k);
    if (tool) ed.setTool(tool.id);
    else if (k === 'x') ((ed.mirrorX = !ed.mirrorX), ed.emit('settings'));
    else if (k === ' ') (e.preventDefault(), togglePlay());
    else if (k === 'arrowleft') ed.selectFrame(ed.frameIndex - 1);
    else if (k === 'arrowright') ed.selectFrame(ed.frameIndex + 1);
    else if (k === '+' || k === '=') view.zoomBy(1.25);
    else if (k === '-') view.zoomBy(0.8);
    else if (k === '0') view.fit();
  });

  ed.emit('structure');
}
