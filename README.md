# Gameart

Mobile-first Web-App (PWA) zum Erstellen von Pixelart und Sprite-Animationen für Godot – unterwegs auf Handy und Tablet, offline nutzbar. Ein Low-Poly-3D-Modeler mit glTF/GLB-Export folgt.

## Funktionen (Pixelart-Editor)

- **Werkzeuge:** Stift, Radierer, Füllen, Pipette, Linie, Rechteck (Rahmen/gefüllt), Verschieben, Spiegel-Modus (symmetrisch zeichnen), Ebene spiegeln
- **Paletten:** Vorlagen, eigene Farben, `.hex`-Import/Export (z. B. von Lospec), Palette aus Bildfarben
- **Ebenen:** hinzufügen, duplizieren, sortieren, ausblenden, Deckkraft, zusammenführen
- **Animation:** Frames hinzufügen/duplizieren/sortieren, Wiedergabe mit einstellbaren fps, Zwiebelschicht
- **Export:** PNG (aktueller Frame), Spritesheet-PNG (Zeile oder Raster, 1×–8× skaliert), **Godot 4 SpriteFrames (`.tres`)** für `AnimatedSprite2D`
- **Speichern:** automatisch im Browser (IndexedDB), Projektliste, Projektdatei `.gameart.json` für Backups, PNG-Import
- **Bedienung:** ein Finger zeichnet, zwei Finger verschieben/zoomen; am Rechner Mausrad-Zoom, Rechtsklick-Verschieben, Tastenkürzel (B, E, G, I, L, U, M, X, Strg+Z/Y, Leertaste, ←/→)
- Rückgängig/Wiederholen (100 Schritte)

## In Godot verwenden

1. Spritesheet-PNG und `.tres` in **denselben Ordner** im Godot-Projekt legen (der Pfad in der `.tres` ist relativ).
2. `AnimatedSprite2D` anlegen und die `.tres` als *Sprite Frames* zuweisen. Animation heißt `default`.
3. Alternativ für `Sprite2D`: nur das Spritesheet nutzen und `hframes`/`vframes` setzen (Werte zeigt der Export-Dialog).
4. Für scharfe Pixel: *Projekteinstellungen → Rendering → Textures → Default Texture Filter = Nearest*.

## Entwicklung

```bash
npm install
npm run dev        # Dev-Server (auch im LAN erreichbar, zum Testen am Handy)
npm test           # Unit-Tests (Vitest)
npm run build      # Typecheck + Produktions-Build nach dist/
```

Stack: Vite + TypeScript ohne UI-Framework, `vite-plugin-pwa` (Service Worker, Manifest).

### Struktur

```
src/
  main.ts        Hash-Router, lädt die Teil-Apps lazy (#/pixel, #/3d)
  shared/        gemeinsam genutzt: IndexedDB, Dateien, DOM-Helfer, Icons
  pixel/         Pixelart-Editor
    document.ts    Datenmodell + Dateiformat
    raster.ts      reine Pixel-Operationen (Linie, Füllen, Compositing …)
    editor.ts      Zustand, Werkzeuge, Undo/Redo (Copy-on-Write)
    view.ts        Canvas-Darstellung, Zoom/Pan, Touch-Eingabe
    export.ts      PNG, Spritesheet, Godot-.tres
    app.ts         Oberfläche
  model3d/       Platzhalter für den 3D-Modeler (Three.js, glTF/GLB)
```

## Veröffentlichen (GitHub Pages)

Der Workflow `.github/workflows/pages.yml` baut bei jedem Push auf `main` und veröffentlicht die App unter `https://<user>.github.io/gameart/`. Einmalig in den Repo-Einstellungen unter *Settings → Pages → Source* „GitHub Actions“ wählen. Danach die Seite am Handy öffnen und „Zum Startbildschirm hinzufügen“ – die App funktioniert dann auch offline.
