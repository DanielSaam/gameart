import { idb } from '../shared/idb';
import type { ModelDoc } from './model';

export interface StoredModel {
  id: string;
  name: string;
  updated: number;
  objects: number;
  faces: number;
  thumb: string;
  doc: ModelDoc;
}

const LAST_KEY = 'model.lastProjectId';

export async function saveModel(doc: ModelDoc, thumb: string): Promise<void> {
  const rec: StoredModel = {
    id: doc.id,
    name: doc.name,
    updated: Date.now(),
    objects: doc.objects.length,
    faces: doc.objects.reduce((n, o) => n + o.mesh.faces.length, 0),
    thumb,
    doc,
  };
  await idb.set('modelProjects', doc.id, rec);
  await idb.set('settings', LAST_KEY, doc.id);
}

export async function listModels(): Promise<StoredModel[]> {
  return (await idb.all<StoredModel>('modelProjects')).sort((a, b) => b.updated - a.updated);
}

export async function loadModel(id: string): Promise<ModelDoc | undefined> {
  return (await idb.get<StoredModel>('modelProjects', id))?.doc;
}

export async function loadLastModel(): Promise<ModelDoc | undefined> {
  const id = await idb.get<string>('settings', LAST_KEY);
  return id ? loadModel(id) : undefined;
}

export async function deleteModel(id: string): Promise<void> {
  await idb.del('modelProjects', id);
}
