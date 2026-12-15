import { h } from '../shared/dom';

/**
 * Placeholder for the low-poly 3D modeler (Three.js, glTF/GLB export).
 * It will live entirely in src/model3d and reuse src/shared.
 */
export function mount3dApp(root: HTMLElement): void {
  root.classList.add('placeholder-app');
  root.replaceChildren(
    h(
      'div',
      { class: 'placeholder' },
      h('h1', {}, '3D-Modellierung'),
      h('p', {}, 'Hier entsteht der Low-Poly-Modeler mit Export als glTF/GLB für Godot.'),
      h('a', { href: '#/pixel', class: 'button primary' }, 'Zurück zum Pixelart-Editor'),
    ),
  );
}
