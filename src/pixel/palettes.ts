import { hexToPixel, type Pixel } from './color';

export interface PalettePreset {
  name: string;
  colors: string[];
}

export const PALETTE_PRESETS: PalettePreset[] = [
  {
    name: 'Gameart 16',
    colors: [
      '#0b0b12', '#2b2b3a', '#5a5a6e', '#9a9aae', '#e8e8f0', '#6b2a2a', '#c0392b', '#f08a4b',
      '#f5d36b', '#4a8f3c', '#9bd65a', '#1f4e79', '#3a8fd6', '#8fd3ff', '#6b3fa0', '#d07ab8',
    ],
  },
  { name: 'Handheld (4 Grüntöne)', colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'] },
  { name: 'Graustufen 8', colors: ['#000000', '#242424', '#494949', '#6d6d6d', '#929292', '#b6b6b6', '#dbdbdb', '#ffffff'] },
  {
    name: 'Erde & Wald',
    colors: ['#2a1d14', '#4d3221', '#7a4f30', '#a8743f', '#d6a66a', '#f2d9a6', '#1f3324', '#35573a', '#5c8a4b', '#93b86a', '#3d5f78', '#8ab4c9'],
  },
];

export function presetToPixels(p: PalettePreset): Pixel[] {
  return p.colors.map(hexToPixel);
}

/** Parses a .hex palette file (one RRGGBB per line, as exported by Lospec and others). */
export function parseHexPalette(text: string): Pixel[] {
  const out: Pixel[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('//')) continue;
    if (/^#?[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(line)) out.push(hexToPixel(line));
  }
  return out;
}
