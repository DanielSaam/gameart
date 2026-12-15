import { Color, MeshStandardMaterial, NearestFilter, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import type { Material3D } from './model';

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Textur konnte nicht geladen werden.'));
    img.src = src;
  });
}

/** Pixel-art friendly texture: nearest filtering, repeating. */
export function pixelTexture(image?: HTMLImageElement): Texture {
  const t = new Texture(image);
  t.colorSpace = SRGBColorSpace;
  t.magFilter = NearestFilter;
  t.minFilter = NearestFilter;
  t.generateMipmaps = false;
  t.wrapS = t.wrapT = RepeatWrapping;
  if (image) t.needsUpdate = true;
  return t;
}

export function threeMaterial(m: Material3D, map: Texture | null): MeshStandardMaterial {
  // transparent texture pixels are cut out (alpha mask), like sprites in Godot
  return new MeshStandardMaterial({ name: m.name, color: new Color(m.color), map, alphaTest: map ? 0.5 : 0, roughness: 1, metalness: 0 });
}

/** Caches textures per image so re-syncing the scene doesn't reload them. */
export class TextureCache {
  private cache = new Map<string, Texture>();
  constructor(private onLoad: () => void) {}

  get(png: string): Texture {
    let t = this.cache.get(png);
    if (!t) {
      t = pixelTexture();
      const tex = t;
      loadImage(png)
        .then((img) => {
          tex.image = img;
          tex.needsUpdate = true;
          this.onLoad();
        })
        .catch(() => {});
      this.cache.set(png, t);
    }
    return t;
  }

  /** Frees textures that are no longer referenced. */
  prune(keep: Set<string>): void {
    for (const [k, t] of this.cache)
      if (!keep.has(k)) {
        t.dispose();
        this.cache.delete(k);
      }
  }
}
