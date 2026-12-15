import { h, modal, toast } from '../shared/dom';
import { downloadBlob, pickFile, shareOrDownload } from '../shared/files';
import { pixelToHex } from './color';
import { createDoc, deserializeDoc, MAX_SIZE, serializeDoc, type PixelDoc } from './document';
import type { Editor } from './editor';
import { buildSpritesheet, compositeFrame, godotSpriteFrames, imageFileToSurface, safeName, surfaceToPngBlob } from './export';
import { scaleNearest } from './raster';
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
    // collect up to 64 colors from the image as palette
    const colors = new Set<number>();
    for (const p of s.data) if (p >>> 24 === 255 && colors.size < 64) colors.add(p);
    if (colors.size) doc.palette = [...colors];
    return doc;
  }
  return deserializeDoc(await file.text());
}

export function saveProjectFile(doc: PixelDoc): void {
  downloadBlob(new Blob([serializeDoc(doc)], { type: 'application/json' }), `${safeName(doc.name)}.gameart.json`);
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
              await shareOrDownload(await surfaceToPngBlob(s), doc.frames.length > 1 ? `${name}_${ed.frameIndex + 1}.png` : `${name}.png`);
            }),
          },
          'PNG – aktueller Frame',
        ),
        h(
          'button',
          {
            onclick: run(async () => {
              const { sheet } = buildSpritesheet(doc, sheetOpts());
              await shareOrDownload(await surfaceToPngBlob(sheet), `${name}_sheet.png`);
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
              await shareOrDownload(new Blob([tres], { type: 'text/plain' }), `${name}_frames.tres`);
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
          onclick: () => {
            const text = ed.doc.palette.map((p) => pixelToHex(p).slice(1, 7)).join('\n') + '\n';
            downloadBlob(new Blob([text], { type: 'text/plain' }), `${safeName(ed.doc.name)}.hex`);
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

