import { h, modal, toast } from '../shared/dom';
import { pickFile, saveFile, type SaveResult } from '../shared/files';
import { pixelToHex } from './color';
import { createDoc, deserializeDoc, MAX_SIZE, serializeDoc, type PixelDoc } from './document';
import type { Editor } from './editor';
import { buildSpritesheet, compositeFrame, godotSpriteFrames, imageFileToSurface, safeName, surfaceToCanvas, surfaceToPngBlob } from './export';
import { uid } from '../shared/ids';
import { guessFrameSize, scaleNearest, sliceSheet } from './raster';
import { PALETTE_PRESETS, parseHexPalette, presetToPixels } from './palettes';
import { deleteProject, listProjects, loadProjectWithHistory, type LoadedProject } from './storage';

const SIZES = [8, 16, 24, 32, 48, 64, 128];

function numberField(label: string, value: number, min: number, max: number): [HTMLElement, HTMLInputElement] {
  const input = h('input', { type: 'number', value: String(value), min: String(min), max: String(max), inputmode: 'numeric' });
  return [h('label', { class: 'field' }, h('span', {}, label), input), input];
}

function clampSize(v: number): number {
  return Math.max(1, Math.min(MAX_SIZE, Math.round(v) || 1));
}

export async function newDocDialog(): Promise<PixelDoc | null> {
  return modal<PixelDoc>('Neues Bild', (close) => {
    const [nameF, nameI] = [h('label', { class: 'field' }, h('span', {}, 'Name')), h('input', { type: 'text', value: 'Sprite' })];
    nameF.append(nameI);
    const [wF, wI] = numberField('Breite', 32, 1, MAX_SIZE);
    const [hF, hI] = numberField('Höhe', 32, 1, MAX_SIZE);
    const presets = h(
      'div',
      { class: 'chips' },
      SIZES.map((s) => h('button', { class: 'chip', onclick: () => ((wI.value = String(s)), (hI.value = String(s))) }, `${s}×${s}`)),
    );
    const palSel = h('select', {}, PALETTE_PRESETS.map((p, i) => h('option', { value: String(i) }, p.name)));
    return [
      nameF,
      h('div', { class: 'row' }, wF, hF),
      presets,
      h('label', { class: 'field' }, h('span', {}, 'Palette'), palSel),
      h(
        'button',
        {
          class: 'primary',
          onclick: () =>
            close(
              createDoc({
                name: nameI.value.trim() || 'Sprite',
                width: clampSize(+wI.value),
                height: clampSize(+hI.value),
                palette: presetToPixels(PALETTE_PRESETS[+palSel.value]),
              }),
            ),
        },
        'Erstellen',
      ),
    ];
  });
}

export async function resizeDialog(ed: Editor): Promise<void> {
  await modal<true>('Bildgröße ändern', (close) => {
    const [wF, wI] = numberField('Breite', ed.doc.width, 1, MAX_SIZE);
    const [hF, hI] = numberField('Höhe', ed.doc.height, 1, MAX_SIZE);
    const anchor = h(
      'select',
      {},
      h('option', { value: '0.5,0.5' }, 'Mitte'),
      h('option', { value: '0,0' }, 'Oben links'),
      h('option', { value: '0.5,1' }, 'Unten (Mitte)'),
      h('option', { value: '0.5,0' }, 'Oben (Mitte)'),
    );
    return [
      h('div', { class: 'row' }, wF, hF),
      h('label', { class: 'field' }, h('span', {}, 'Inhalt ausrichten'), anchor),
      h('p', { class: 'hint' }, 'Pixel werden nicht skaliert, sondern der Rand wird erweitert oder abgeschnitten.'),
      h(
        'button',
        {
          class: 'primary',
          onclick: () => {
            const [ax, ay] = anchor.value.split(',').map(Number);
            ed.resize(clampSize(+wI.value), clampSize(+hI.value), ax, ay);
            close(true);
          },
        },
        'Übernehmen',
      ),
    ];
  });
}

export async function projectsDialog(currentId: string): Promise<LoadedProject | null> {
  const projects = await listProjects();
  return modal<LoadedProject>('Projekte', (close) => {
    if (!projects.length) return [h('p', { class: 'hint' }, 'Noch keine gespeicherten Projekte.')];
    const list = h('ul', { class: 'project-list' });
    for (const p of projects) {
      const li = h(
        'li',
        { class: p.id === currentId ? 'active' : '' },
        h('img', { src: p.thumb, alt: '', class: 'pixelated' }),
        h('div', { class: 'grow' }, h('strong', {}, p.name), h('small', {}, `${p.width}×${p.height} · ${p.frames} Frame${p.frames === 1 ? '' : 's'} · ${new Date(p.updated).toLocaleString('de-DE')}`)),
        h('button', { onclick: async () => close((await loadProjectWithHistory(p.id)) ?? null) }, 'Öffnen'),
        p.id === currentId
          ? null
          : h(
              'button',
              {
                class: 'danger',
                onclick: async () => {
                  if (!confirm(`„${p.name}“ wirklich löschen?`)) return;
                  await deleteProject(p.id);
                  li.remove();
                },
              },
              'Löschen',
            ),
      );
      list.append(li);
    }
    return [list, h('p', { class: 'hint' }, 'Projekte werden automatisch auf diesem Gerät gespeichert. Für Backups „Projektdatei speichern“ nutzen.')];
  });
}

/** Opens a .gameart.json project, or a PNG as a new single-frame document. */
export async function openFile(): Promise<PixelDoc | null> {
  const file = await pickFile('.json,.gameart,application/json,image/png,image/gif,image/webp');
  if (!file) return null;
  if (file.type.startsWith('image/')) {
    const s = await imageFileToSurface(file, MAX_SIZE);
    const doc = createDoc({ name: file.name.replace(/\.[^.]+$/, ''), width: s.width, height: s.height, palette: presetToPixels(PALETTE_PRESETS[0]) });
    doc.frames[0].cels[doc.layers[0].id] = s.data;
    const colors = imagePalette(s);
    if (colors.length) doc.palette = colors;
    return doc;
  }
  return deserializeDoc(await file.text());
}

export async function saveProjectFile(doc: PixelDoc): Promise<void> {
  try {
    report(await saveFile(new Blob([serializeDoc(doc)], { type: 'application/json' }), `${safeName(doc.name)}.gameart.json`, { id: 'gameart-project', description: 'Gameart-Projekt' }));
  } catch (e) {
    toast((e as Error).message);
  }
}

/** Short confirmation after saving; the share sheet and downloads say nothing on their own. */
export function report(result: SaveResult): void {
  if (result === 'saved') toast('Gespeichert.');
  else if (result === 'downloaded') toast('Im Download-Ordner gespeichert.');
}

export async function exportDialog(ed: Editor): Promise<void> {
  await modal<true>('Exportieren', () => {
    const doc = ed.doc;
    const name = safeName(doc.name);
    const scale = h('select', {}, [1, 2, 4, 8].map((s) => h('option', { value: String(s) }, `${s}×`)));
    const [colF, colI] = numberField('Spalten (0 = eine Zeile)', 0, 0, 64);
    const info = h('p', { class: 'hint' });
    const updateInfo = () => {
      const { layout } = buildSpritesheet({ ...doc, frames: doc.frames.slice(0, 1) }, { scale: +scale.value });
      const n = doc.frames.length;
      const cols = +colI.value > 0 ? Math.min(+colI.value, n) : n;
      info.textContent = `Spritesheet: ${n} Frames à ${layout.frameWidth}×${layout.frameHeight} px, Godot Sprite2D: hframes = ${cols}, vframes = ${Math.ceil(n / cols)}.`;
    };
    scale.onchange = colI.oninput = updateInfo;
    updateInfo();
    const run = (fn: () => Promise<void>) => async () => {
      try {
        await fn();
      } catch (e) {
        toast((e as Error).message);
      }
    };
    const sheetOpts = () => ({ scale: +scale.value, columns: +colI.value });
    return [
      h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', {}, 'Skalierung'), scale), colF),
      info,
      h(
        'div',
        { class: 'stack' },
        h(
          'button',
          {
            onclick: run(async () => {
              const s = scaleNearest(compositeFrame(doc, ed.frameIndex), +scale.value);
              report(await saveFile(() => surfaceToPngBlob(s), doc.frames.length > 1 ? `${name}_${ed.frameIndex + 1}.png` : `${name}.png`, { id: 'gameart-pixel-export', description: 'PNG-Bild' }));
            }),
          },
          'PNG – aktueller Frame',
        ),
        h(
          'button',
          {
            onclick: run(async () => {
              const { sheet } = buildSpritesheet(doc, sheetOpts());
              report(await saveFile(() => surfaceToPngBlob(sheet), `${name}_sheet.png`, { id: 'gameart-pixel-export', description: 'Spritesheet (PNG)' }));
            }),
          },
          'Spritesheet (PNG)',
        ),
        h(
          'button',
          {
            onclick: run(async () => {
              const { layout } = buildSpritesheet(doc, sheetOpts());
              const tres = godotSpriteFrames({ texturePath: `${name}_sheet.png`, layout, fps: doc.fps });
              report(await saveFile(new Blob([tres], { type: 'text/plain' }), `${name}_frames.tres`, { id: 'gameart-pixel-export', description: 'Godot-Ressource' }));
            }),
          },
          'Godot SpriteFrames (.tres)',
        ),
      ),
      h(
        'p',
        { class: 'hint' },
        'Für AnimatedSprite2D: Spritesheet und .tres in denselben Ordner im Godot-Projekt legen und die .tres als „Sprite Frames“ zuweisen. ',
        'Damit Pixel scharf bleiben: Projekteinstellungen → Rendering → Textures → Default Texture Filter auf „Nearest“.',
      ),
      h('hr'),
      h('button', { onclick: () => saveProjectFile(doc) }, 'Projektdatei speichern (.gameart.json)'),
    ];
  });
}

export async function paletteDialog(ed: Editor): Promise<void> {
  await modal<true>('Palette', (close) => {
    const presets = h(
      'div',
      { class: 'stack' },
      PALETTE_PRESETS.map((p) =>
        h(
          'button',
          {
            class: 'palette-preset',
            onclick: () => {
              ed.setPalette(presetToPixels(p));
              close(true);
            },
          },
          h('span', { class: 'mini-swatches' }, p.colors.map((c) => h('i', { style: `background:${c}` }))),
          p.name,
        ),
      ),
    );
    return [
      h('p', { class: 'hint' }, 'Vorlage laden (ersetzt die aktuelle Palette):'),
      presets,
      h('hr'),
      h(
        'button',
        {
          onclick: async () => {
            const f = await pickFile('.hex,.txt,text/plain');
            if (!f) return;
            const colors = parseHexPalette(await f.text());
            if (!colors.length) return toast('Keine Farben in der Datei gefunden.');
            ed.setPalette(colors);
            close(true);
          },
        },
        '.hex-Datei importieren (z. B. von Lospec)',
      ),
      h(
        'button',
        {
          onclick: async () => {
            const text = ed.doc.palette.map((p) => pixelToHex(p).slice(1, 7)).join('\n') + '\n';
            report(await saveFile(new Blob([text], { type: 'text/plain' }), `${safeName(ed.doc.name)}.hex`, { id: 'gameart-palette', description: 'Palette' }));
          },
        },
        'Palette als .hex exportieren',
      ),
      h(
        'button',
        {
          onclick: () => {
            const used = new Set<number>();
            for (const f of ed.doc.frames) for (const cel of Object.values(f.cels)) for (const p of cel) if (p >>> 24) used.add(p);
            if (!used.size) return toast('Das Bild ist noch leer.');
            ed.setPalette([...used].slice(0, 256));
            close(true);
          },
        },
        'Palette aus Bildfarben erzeugen',
      ),
    ];
  });
}


/** Picks a spritesheet image and splits it into frames of a new document. */
export async function importSheetDialog(): Promise<PixelDoc | null> {
  const file = await pickFile('image/png,image/gif,image/webp');
  if (!file) return null;
  const sheet = await imageFileToSurface(file, 4096);
  const guess = guessFrameSize(sheet.width, sheet.height);
  return modal<PixelDoc>('Spritesheet importieren', (close) => {
    const [wF, wI] = numberField('Frame-Breite', guess.w, 1, MAX_SIZE);
    const [hF, hI] = numberField('Frame-Höhe', guess.h, 1, MAX_SIZE);
    const [gF, gI] = numberField('Abstand zwischen Frames', 0, 0, 64);
    const skip = h('input', { type: 'checkbox', checked: true });
    const info = h('p', { class: 'hint' });
    const src = surfaceToCanvas(sheet);
    const zoom = Math.max(1, Math.min(8, Math.floor(400 / Math.max(sheet.width, sheet.height))));
    const preview = h('canvas', { class: 'sheet-preview pixelated', width: String(sheet.width * zoom), height: String(sheet.height * zoom) });
    const createBtn = h('button', { class: 'primary' }, 'Importieren');
    const slice = () => sliceSheet(sheet, clampSize(+wI.value), clampSize(+hI.value), { gap: Math.max(0, +gI.value || 0), skipEmpty: skip.checked });
    const update = () => {
      const fw = clampSize(+wI.value);
      const fh = clampSize(+hI.value);
      const n = slice().length;
      info.textContent = `Bild: ${sheet.width}×${sheet.height} px → ${n} Frame${n === 1 ? '' : 's'} à ${fw}×${fh} px (Zeile für Zeile).`;
      createBtn.disabled = n === 0;
      // draw the image with the frame grid on top
      const g = preview.getContext('2d')!;
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, preview.width, preview.height);
      g.drawImage(src, 0, 0, preview.width, preview.height);
      g.strokeStyle = 'rgba(90,169,255,0.9)';
      g.lineWidth = 1;
      const gap = Math.max(0, +gI.value || 0);
      for (let y = 0; y + fh <= sheet.height; y += fh + gap)
        for (let x = 0; x + fw <= sheet.width; x += fw + gap) g.strokeRect(x * zoom + 0.5, y * zoom + 0.5, fw * zoom - 1, fh * zoom - 1);
    };
    wI.oninput = hI.oninput = gI.oninput = skip.onchange = update;
    createBtn.onclick = () => {
      const frames = slice();
      if (!frames.length) return;
      const doc = createDoc({ name: file.name.replace(/\.[^.]+$/, ''), width: frames[0].width, height: frames[0].height, palette: [] });
      const layerId = doc.layers[0].id;
      doc.frames = frames.map((f) => ({ id: uid('f'), cels: { [layerId]: f.data } }));
      doc.palette = imagePalette(sheet);
      if (!doc.palette.length) doc.palette = presetToPixels(PALETTE_PRESETS[0]);
      close(doc);
    };
    update();
    return [
      h('div', { class: 'sheet-preview-wrap' }, preview),
      h('div', { class: 'row' }, wF, hF),
      gF,
      h('label', { class: 'check' }, skip, 'Leere Frames überspringen'),
      info,
      createBtn,
    ];
  });
}

/** Up to 64 distinct opaque colours of an image, for use as palette. */
export function imagePalette(s: { data: Uint32Array }): number[] {
  const colors = new Set<number>();
  for (const p of s.data) {
    if (p >>> 24 === 255) colors.add(p);
    if (colors.size >= 64) break;
  }
  return [...colors];
}
