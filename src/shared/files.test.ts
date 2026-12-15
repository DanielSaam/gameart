import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from './files';

const g = globalThis as Record<string, unknown>;

afterEach(() => {
  delete g.window;
  vi.unstubAllGlobals();
});

describe('saveFile', () => {
  it('uses the native save dialog and builds the file only after a location was chosen', async () => {
    const written: unknown[] = [];
    const order: string[] = [];
    const picker = vi.fn(async (opts: Record<string, unknown>) => {
      order.push('picker');
      expect(opts.suggestedName).toBe('held.png');
      expect(opts.id).toBe('pixel');
      return { createWritable: async () => ({ write: async (b: unknown) => void written.push(b), close: async () => undefined }) };
    });
    g.window = { showSaveFilePicker: picker };
    const blob = new Blob(['x'], { type: 'image/png' });
    const result = await saveFile(async () => (order.push('build'), blob), 'held.png', { id: 'pixel' });
    expect(result).toBe('saved');
    expect(order).toEqual(['picker', 'build']);
    expect(written).toEqual([blob]);
  });

  it('reports cancel without falling back', async () => {
    const share = vi.fn();
    vi.stubGlobal('navigator', { canShare: () => true, share });
    g.window = { showSaveFilePicker: async () => Promise.reject(new DOMException('cancel', 'AbortError')) };
    expect(await saveFile(new Blob(['x']), 'a.png')).toBe('cancelled');
    expect(share).not.toHaveBeenCalled();
  });

  it('falls back to the share sheet without a save dialog', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { canShare: () => true, share });
    g.window = {};
    expect(await saveFile(new Blob(['x']), 'a.glb')).toBe('shared');
    expect(share).toHaveBeenCalledOnce();
  });
});
