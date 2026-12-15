/** Triggers a download (or the share sheet where downloads are awkward). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/* ---------- "Save as" ---------- */

type BlobSource = Blob | (() => Promise<Blob>);

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  glb: 'model/gltf-binary',
  json: 'application/json',
  tres: 'text/plain',
  hex: 'text/plain',
};

function extOf(filename: string): string {
  return filename.slice(filename.lastIndexOf('.') + 1).toLowerCase();
}

export type SaveResult = 'saved' | 'shared' | 'downloaded' | 'cancelled';

interface SaveFilePickerWindow {
  showSaveFilePicker?: (opts: {
    suggestedName?: string;
    id?: string;
    startIn?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
}

export function canPickSaveLocation(): boolean {
  return typeof (window as unknown as SaveFilePickerWindow).showSaveFilePicker === 'function';
}

/**
 * Saves a file, letting the user choose where:
 * 1. a native "Save as" dialog (File System Access API: desktop Chrome/Edge,
 *    Chrome on Android where available); the browser remembers the last
 *    folder per `id`,
 * 2. otherwise the share sheet (Files app, Drive, …) where files can be shared,
 * 3. otherwise a plain download.
 * The picker is opened before the data is built, so it still counts as a
 * response to the user's tap even if building the file takes a while.
 */
export async function saveFile(source: BlobSource, filename: string, opts: { id?: string; description?: string } = {}): Promise<SaveResult> {
  const getBlob = () => (typeof source === 'function' ? source() : Promise.resolve(source));
  const picker = (window as unknown as SaveFilePickerWindow).showSaveFilePicker;
  if (picker) {
    const ext = extOf(filename);
    const mime = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    let handle: FileSystemFileHandle | null = null;
    try {
      handle = await picker.call(window, {
        suggestedName: filename,
        id: opts.id ?? 'gameart-export',
        startIn: 'downloads',
        types: [{ description: opts.description ?? ext.toUpperCase(), accept: { [mime]: ['.' + ext] } }],
      });
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'cancelled';
      // e.g. SecurityError without user activation: fall through to the other ways
    }
    if (handle) {
      const writable = await handle.createWritable();
      try {
        await writable.write(await getBlob());
      } finally {
        await writable.close();
      }
      return 'saved';
    }
  }
  const blob = await getBlob();
  const file = new File([blob], filename, { type: blob.type || MIME_BY_EXT[extOf(filename)] || '' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
