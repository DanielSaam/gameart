import { idb } from '../shared/idb';
import type { PixelDoc } from './document';
import { compositeFrame, surfaceToCanvas } from './export';
import { scaleNearest } from './raster';

export interface StoredProject {
  id: string;
  name: string;
  updated: number;
  width: number;
  height: number;
  frames: number;
  thumb: string;
  doc: PixelDoc;
}

const LAST_KEY = 'pixel.lastProjectId';

function thumbnail(doc: PixelDoc): string {
  const s = compositeFrame(doc, 0);
  const factor = Math.max(1, Math.floor(64 / Math.max(doc.width, doc.height)));
  return surfaceToCanvas(scaleNearest(s, factor)).toDataURL('image/png');
}

export async function saveProject(doc: PixelDoc): Promise<void> {
  const rec: StoredProject = {
    id: doc.id,
    name: doc.name,
    updated: Date.now(),
    width: doc.width,
    height: doc.height,
    frames: doc.frames.length,
    thumb: thumbnail(doc),
    doc,
  };
  await idb.set('pixelProjects', doc.id, rec);
  await idb.set('settings', LAST_KEY, doc.id);
}

export async function listProjects(): Promise<StoredProject[]> {
  const all = await idb.all<StoredProject>('pixelProjects');
  return all.sort((a, b) => b.updated - a.updated);
}

export async function loadProject(id: string): Promise<PixelDoc | undefined> {
  return (await idb.get<StoredProject>('pixelProjects', id))?.doc;
}

export async function loadLastProject(): Promise<PixelDoc | undefined> {
  const id = await idb.get<string>('settings', LAST_KEY);
  return id ? loadProject(id) : undefined;
}

export async function deleteProject(id: string): Promise<void> {
  await idb.del('pixelProjects', id);
}

/** Asks the browser not to evict our data (important for an offline art app). */
export async function requestPersistence(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* not supported */
  }
}
