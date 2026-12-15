import { h, modal, toast } from '../shared/dom';
import { pickFile, saveFile, type SaveResult } from '../shared/files';
import { compositeFrame, safeName, surfaceToCanvas } from '../pixel/export';
import { listProjects, loadProject } from '../pixel/storage';
import type { ModelEditor } from './editor';
import { COLLISION_HINTS, exportGlb, type CollisionHint } from './export';
import { loadImage } from './materials';
import { createModelDoc, deserializeModel, serializeModel, type MaterialTexture, type ModelDoc } from './model';
import { PRIMITIVES } from './primitives';
import { deleteModel, listModels, loadModel } from './storage';

const MAX_TEXTURE = 1024;

export async function addPrimitiveDialog(ed: ModelEditor): Promise<void> {
  await modal<true>('Objekt hinzufügen', (close) => {
    const optBox = h('div', { class: 'prim-options' });
    const choose = (p: (typeof PRIMITIVES)[number]) => {
      if (!p.options) {
        ed.addPrimitive(p.kind);
        return close(true);
      }
      const o = p.options;
      const input = h('input', { type: 'number', min: String(o.min), max: String(o.max), value: String(o.value), inputmode: 'numeric' });
      const add = () => {
        ed.addPrimitive(p.kind, Math.min(o.max, Math.max(o.min, Math.round(+input.value || o.value))));
        close(true);
      };
      optBox.replaceChildren(
        h('label', { class: 'field grow' }, h('span', {}, `${p.label}: ${o.label} (${o.min}–${o.max})`), input),
        h('button', { class: 'primary', onclick: add }, 'Hinzufügen'),
      );
      grid.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.textContent === p.label));
      input.focus();
    };
    const grid = h('div', { class: 'prim-grid' }, PRIMITIVES.map((p) => h('button', { onclick: () => choose(p) }, p.label)));
    return [
      grid,
      optBox,
      h('p', { class: 'hint' }, 'Alle Grundformen sind etwa 1 m groß (1 Einheit = 1 m in Godot) und stehen auf dem Boden. Formen mit Optionen (Segmente, Stufen …) fragen nach dem Antippen nach.'),
    ];
  });
}

export async function newModelDialog(): Promise<ModelDoc | null> {
  const name = prompt('Name des neuen Modells', 'Modell');
  if (name === null) return null;
  return createModelDoc(name.trim() || 'Modell');
}

export async function modelsDialog(currentId: string): Promise<ModelDoc | null> {
  const models = await listModels();
  return modal<ModelDoc>('3D-Projekte', (close) => {
    if (!models.length) return [h('p', { class: 'hint' }, 'Noch keine gespeicherten Modelle.')];
    const list = h('ul', { class: 'project-list' });
    for (const p of models) {
      const li = h(
        'li',
        { class: p.id === currentId ? 'active' : '' },
        h('img', { src: p.thumb, alt: '' }),
        h('div', { class: 'grow' }, h('strong', {}, p.name), h('small', {}, `${p.objects} Objekt${p.objects === 1 ? '' : 'e'} · ${p.faces} Flächen · ${new Date(p.updated).toLocaleString('de-DE')}`)),
        h('button', { onclick: async () => close((await loadModel(p.id)) ?? null) }, 'Öffnen'),
        p.id === currentId
          ? null
          : h(
              'button',
              {
                class: 'danger',
                onclick: async () => {
                  if (!confirm(`„${p.name}“ wirklich löschen?`)) return;
                  await deleteModel(p.id);
                  li.remove();
                },
              },
              'Löschen',
            ),
      );
      list.append(li);
    }
    return [list, h('p', { class: 'hint' }, 'Modelle werden automatisch auf diesem Gerät gespeichert. Für Backups „Projektdatei speichern“ nutzen.')];
  });
}

export async function openModelFile(): Promise<ModelDoc | null> {
  const file = await pickFile('.json,application/json');
  if (!file) return null;
  return deserializeModel(await file.text());
}

export async function saveModelFile(doc: ModelDoc): Promise<void> {
  try {
    report(await saveFile(new Blob([serializeModel(doc)], { type: 'application/json' }), `${safeName(doc.name)}.gameart3d.json`, { id: 'gameart-project', description: 'Gameart-3D-Projekt' }));
  } catch (e) {
    toast((e as Error).message);
  }
}

function report(result: SaveResult): void {
  if (result === 'saved') toast('Gespeichert.');
  else if (result === 'downloaded') toast('Im Download-Ordner gespeichert.');
}

export async function exportDialog(ed: ModelEditor): Promise<void> {
  await modal<true>('Exportieren für Godot', () => {
    const name = h('input', { type: 'text', value: safeName(ed.doc.name) });
    const col = h('select', {}, COLLISION_HINTS.map((c) => h('option', { value: c.value }, c.label)));
    const btn = h('button', { class: 'primary' }, 'GLB exportieren');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        report(
          await saveFile(() => exportGlb(ed.doc, { collision: col.value as CollisionHint }), `${safeName(name.value) || 'modell'}.glb`, {
            id: 'gameart-3d-export',
            description: 'glTF-Binärdatei',
          }),
        );
      } catch (e) {
        toast((e as Error).message);
      } finally {
        btn.disabled = false;
      }
    });
    return [
      h('label', { class: 'field' }, h('span', {}, 'Dateiname'), name),
      h('label', { class: 'field' }, h('span', {}, 'Kollision in Godot erzeugen'), col),
      btn,
      h(
        'p',
        { class: 'hint' },
        'Die .glb-Datei einfach in den Godot-Projektordner legen, Godot 4 importiert sie automatisch als Szene (Materialien und Texturen sind eingebettet). ',
        'Jedes Objekt wird ein eigener Knoten. Pixel-Texturen sehen in Godot scharf aus, wenn du im Material unter „Sampling > Filter“ Nearest wählst ',
        '(oder global: Projekteinstellungen > Rendering > Texturen > Standard-Texturfilter = Nearest).',
      ),
    ];
  });
}

/* ---------- materials & textures ---------- */

async function pixelProjectTexture(projectId: string, frame = 0): Promise<MaterialTexture> {
  const doc = await loadProject(projectId);
  if (!doc) throw new Error('Pixel-Projekt nicht gefunden.');
  const f = Math.min(Math.max(0, frame), doc.frames.length - 1);
  const png = surfaceToCanvas(compositeFrame(doc, f)).toDataURL('image/png');
  return { png, name: doc.frames.length > 1 ? `${doc.name} (Frame ${f + 1})` : doc.name, width: doc.width, height: doc.height, pixelProjectId: doc.id, pixelFrame: f };
}

async function fileTexture(file: File): Promise<MaterialTexture> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const s = Math.min(1, MAX_TEXTURE / Math.max(img.width, img.height));
    const c = h('canvas', { width: Math.round(img.width * s), height: Math.round(img.height * s) });
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { png: c.toDataURL('image/png'), name: file.name.replace(/\.[^.]+$/, ''), width: c.width, height: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function pickPixelProject(): Promise<MaterialTexture | null> {
  const projects = await listProjects();
  return modal<MaterialTexture>('Textur aus Pixel-Projekt', (close) => {
    if (!projects.length) return [h('p', { class: 'hint' }, 'Noch keine Pixel-Projekte. Male zuerst etwas im Pixelart-Editor.')];
    const list = h('ul', { class: 'project-list' });
    for (const p of projects) {
      const frame = h('select', { class: 'frame-select' }, Array.from({ length: p.frames }, (_, i) => h('option', { value: String(i) }, `Frame ${i + 1}`)));
      list.append(
        h(
          'li',
          {},
          h('img', { src: p.thumb, alt: '', class: 'pixelated' }),
          h('div', { class: 'grow' }, h('strong', {}, p.name), h('small', {}, `${p.width}×${p.height}`), p.frames > 1 ? frame : null),
          h(
            'button',
            {
              onclick: async () => {
                try {
                  close(await pixelProjectTexture(p.id, +frame.value));
                } catch (e) {
                  toast((e as Error).message);
                }
              },
            },
            'Nehmen',
          ),
        ),
      );
    }
    return [list];
  });
}

export async function materialDialog(ed: ModelEditor, id: string): Promise<void> {
  await modal<true>('Material', (close) => {
    const mat = () => ed.doc.materials.find((m) => m.id === id);
    const m = mat();
    if (!m) return [];
    const name = h('input', { type: 'text', value: m.name });
    const color = h('input', { type: 'color', value: m.color, class: 'color-field' });
    const texBox = h('div', { class: 'texture-box' });
    const renderTex = () => {
      const t = mat()?.texture;
      texBox.replaceChildren(
        t ? h('img', { src: t.png, alt: '', class: 'pixelated texture-preview' }) : h('div', { class: 'texture-preview empty' }, 'keine'),
        h(
          'div',
          { class: 'stack grow' },
          t ? h('small', { class: 'hint' }, `${t.name} · ${t.width}×${t.height}`) : null,
          h('button', { onclick: () => setTex(pickPixelProject()) }, 'Aus Pixel-Projekt …'),
          h('button', { onclick: async () => {
            const f = await pickFile('image/png,image/gif,image/webp,image/jpeg');
            if (f) setTex(fileTexture(f));
          } }, 'Bilddatei …'),
          t?.pixelProjectId ? h('button', { onclick: () => setTex(pixelProjectTexture(t.pixelProjectId!, t.pixelFrame)) }, 'Aus Pixel-Projekt aktualisieren') : null,
          t ? h('button', { class: 'danger', onclick: () => (ed.updateMaterial(id, { texture: undefined }), renderTex()) }, 'Textur entfernen') : null,
        ),
      );
    };
    const setTex = async (p: Promise<MaterialTexture | null>) => {
      try {
        const t = await p;
        if (!t) return;
        // a texture usually should not be tinted: switch a colored material to white
        ed.updateMaterial(id, mat()?.texture ? { texture: t } : { texture: t, color: '#ffffff' });
        color.value = mat()!.color;
        renderTex();
      } catch (e) {
        toast((e as Error).message);
      }
    };
    renderTex();
    name.addEventListener('change', () => ed.updateMaterial(id, { name: name.value.trim() || 'Material' }));
    color.addEventListener('change', () => ed.updateMaterial(id, { color: color.value }));
    return [
      h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', {}, 'Name'), name), h('label', { class: 'field color-label' }, h('span', {}, 'Farbe'), color)),
      h('div', { class: 'field' }, h('span', {}, 'Textur'), texBox),
      h('p', { class: 'hint' }, 'Texturen werden per Box-Projektion aufgelegt: 1 m = 1 Bildbreite. Mit „UV“ im Flächen-Modus lässt sich das für ausgewählte Flächen neu berechnen.'),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'primary', onclick: () => (ed.applyMaterial(id), close(true)) }, ed.mode === 'face' && ed.selFaces.size ? 'Auf Auswahl anwenden' : 'Auf Objekt anwenden'),
        h('button', { class: 'danger', onclick: () => (ed.deleteMaterial(id), close(true)) }, 'Löschen'),
      ),
    ];
  });
}
