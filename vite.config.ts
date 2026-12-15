/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH is set by the GitHub Pages workflow (e.g. "/gameart/").
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  // Three.js lives in the lazily loaded 3D chunk
  build: { chunkSizeWarningLimit: 900 },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon.svg'],
      manifest: {
        name: 'Gameart – Pixelart & 3D für Godot',
        short_name: 'Gameart',
        description: 'Pixelart, Sprite-Animationen und Low-Poly-3D-Modelle unterwegs erstellen und für Godot exportieren.',
        lang: 'de',
        theme_color: '#1b1b24',
        background_color: '#1b1b24',
        display: 'standalone',
        orientation: 'any',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
      },
    }),
  ],
  test: {
    environment: 'node',
  },
});
