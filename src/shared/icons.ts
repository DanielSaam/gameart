/** Inline SVG icons (24×24, stroke-based) so the app works fully offline. */
const paths: Record<string, string> = {
  pencil: 'M4 20l4-1L19 8l-3-3L5 16l-1 4zM14 7l3 3',
  eraser: 'M8 20h12M5 15l8-8 6 6-6 6H9l-4-4z',
  fill: 'M5 11l7-7 7 7-7 7-7-7zM5 11h14M20 16c0 1.5-1 3-2 3s-2-1.5-2-3 2-3 2-3 2 1.5 2 3z',
  picker: 'M14 4l6 6M17 7l-9 9-3 1 1-3 9-9M4 20l2-2',
  line: 'M5 19L19 5',
  rect: 'M5 6h14v12H5z',
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  mirror: 'M12 3v18M9 6L4 12l5 6V6zM15 6l5 6-5 6V6z',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  play: 'M7 4l13 8-13 8V4z',
  pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  plus: 'M12 5v14M5 12h14',
  copy: 'M8 8h11v11H8zM5 16V5h11',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  left: 'M19 12H5M11 6l-6 6 6 6',
  right: 'M5 12h14M13 6l6 6-6 6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10 10 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.9M6.6 6.6C3.9 8.3 2 12 2 12s4 7 10 7a9.7 9.7 0 005.4-1.6',
  onion: 'M12 4c4 3 6 6 6 9a6 6 0 01-12 0c0-3 2-6 6-9zM12 9c2 1.5 3 3 3 4.5',
  grid: 'M4 4h16v16H4zM4 10h16M4 15h16M10 4v16M15 4v16',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM4 7.5l8 4.5 8-4.5M12 12v9',
  rotate: 'M20 12a8 8 0 11-2.3-5.6M20 4v5h-5',
  scale: 'M4 20h7v-7H4zM14 4h6v6M20 4l-8 8',
  pointer: 'M6 3l13 8-6 1.5L10 19 6 3z',
  vertex: 'M6 17.5L12 7l6 10.5H6zM12 4a2.5 2.5 0 110 5 2.5 2.5 0 010-5zM5 15a2.5 2.5 0 110 5 2.5 2.5 0 010-5zM19 15a2.5 2.5 0 110 5 2.5 2.5 0 010-5z',
  face: 'M4 19L12 5l8 14H4zM9 16l3-5 3 5H9z',
  magnet: 'M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4H6zM6 8h4M14 8h4',
  multi: 'M4 4h10v10H4zM10 10h10v10H10z',
  selectAll: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z',
  extrude: 'M4 20h16M7 20v-6h10v6M12 11V3M8.5 6.5L12 3l3.5 3.5',
  inset: 'M4 4h16v16H4zM9 9h6v6H9zM4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5',
  subdivide: 'M4 4h16v16H4zM4 4l16 16M20 4L4 20',
  flip: 'M12 3v18M4 8l4 4-4 4M20 8l-4 4 4 4',
  weld: 'M4 6l8 6-8 6M20 6l-8 6 8 6',
  polygon: 'M5 18l2-11 10-2 2 10-8 5-6-2z',
  uv: 'M4 5v7a4 4 0 008 0V5M14 5l3 14 3-14',
  export: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  palette: 'M12 3a9 9 0 100 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 004-4c0-4.5-4-8-9-8zM7.5 12a1 1 0 100-.01M10 7.5a1 1 0 100-.01M15 7.5a1 1 0 100-.01',
  edge: 'M7 17L17 7M4 17a3 3 0 106 0 3 3 0 00-6 0zM14 7a3 3 0 106 0 3 3 0 00-6 0z',
  loopcut: 'M4 5h16v14H4zM12 2v20',
  smooth: 'M3 15c3-6 6-6 9 0s6 6 9 0',
  symmetry: 'M12 3v18M9 7l-5 5 5 5V7zM15 7l5 5-5 5',
  separate: 'M4 4h7v7H4zM13 13h7v7h-7z',
  collapse: 'M3 12h5M16 12h5M8 8l4 4-4 4M16 8l-4 4 4 4',
  merge: 'M12 4v10M7 9l5 5 5-5M5 20h14',
  select: 'M4 7V4h3M10 4h4M17 4h3v3M20 10v4M20 17v3h-3M14 20h-4M7 20H4v-3M4 14v-4',
  cut: 'M6 7a2.5 2.5 0 100-.01M6 17a2.5 2.5 0 100-.01M8 8l12 9M8 16L20 7',
  paste: 'M8 5H6v15h12V5h-2M9 3h6v4H9z',
  rotateCw: 'M20 12a8 8 0 11-2.3-5.6M20 4v5h-5',
  flipV: 'M3 12h18M8 4l4 4 4-4M8 20l4-4 4 4',
  close: 'M6 6l12 12M18 6L6 18',
  importImg: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4M12 2v6M9.5 5.5L12 8l2.5-2.5',
};

export function icon(name: keyof typeof paths | string, size = 22): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', paths[name] ?? '');
  svg.append(p);
  return svg;
}
