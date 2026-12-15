import './styles.css';
import { registerSW } from 'virtual:pwa-register';

/**
 * Tiny hash router. Each tool of the app is a module under src/<name>/ that
 * exports a mount function; they are loaded lazily so the 3D part (with
 * Three.js) won't slow down the pixel editor.
 */
const routes: Record<string, () => Promise<(root: HTMLElement) => void | Promise<void>>> = {
  '#/pixel': () => import('./pixel/app').then((m) => m.mountPixelApp),
  '#/3d': () => import('./model3d/app').then((m) => m.mount3dApp),
};

const root = document.getElementById('app')!;

async function route() {
  const key = routes[location.hash] ? location.hash : '#/pixel';
  const mount = await routes[key]();
  await mount(root);
}

// Apps register global listeners, so switching apps simply reloads the page.
window.addEventListener('hashchange', () => location.reload());
route();

registerSW({ immediate: true });
