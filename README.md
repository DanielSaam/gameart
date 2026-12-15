# Gameart

Mobile-first Web-App (PWA) zum Erstellen von Pixelart, Sprite-Animationen und Low-Poly-3D-Modellen für Godot – unterwegs auf Handy und Tablet, offline nutzbar.

## Funktionen (Pixelart-Editor)

- **Werkzeuge:** Stift, Radierer, Füllen, Pipette, Linie, Rechteck (Rahmen/gefüllt), Verschieben, Auswahl (verschieben, kopieren, ausschneiden, einfügen, drehen, spiegeln – auch zwischen Frames), Spiegel-Modus (symmetrisch zeichnen), Ebene spiegeln
- **Paletten:** Vorlagen, eigene Farben, `.hex`-Import/Export (z. B. von Lospec), Palette aus Bildfarben
- **Ebenen:** hinzufügen, duplizieren, sortieren, ausblenden, Deckkraft, zusammenführen
- **Animation:** Frames hinzufügen/duplizieren/sortieren, Wiedergabe mit einstellbaren fps, Zwiebelschicht
- **Export:** PNG (aktueller Frame), Spritesheet-PNG (Zeile oder Raster, 1×–8× skaliert), **Godot 4 SpriteFrames (`.tres`)** für `AnimatedSprite2D`
- **Speichern:** automatisch im Browser (IndexedDB), Projektliste, Projektdatei `.gameart.json` für Backups, PNG-Import, Spritesheet-Import (in Frames zerlegen), Bild in die aktuelle Ebene einfügen
- **Bedienung:** ein Finger zeichnet, zwei Finger verschieben/zoomen; am Rechner Mausrad-Zoom, Rechtsklick-Verschieben, Tastenkürzel (B, E, G, I, L, U, M, X, Strg+Z/Y, Leertaste, ←/→)
- Rückgängig/Wiederholen (100 Schritte)

## Funktionen (3D-Modeler, `#/3d`)

- **Grundformen:** Würfel, Fläche, Zylinder, Kegel, Kugel, Ico-Kugel, Ring (Torus), Rohr, Treppe, Pyramide, Kapsel, Kuppel, Keil/Rampe (Segmente/Stufen einstellbar) – 1 Einheit = 1 m in Godot
- **Modi:** Objekt, Punkte, Kanten, Flächen; Gizmo zum Verschieben/Drehen/Skalieren (auch für Punkte und Flächen), Einrasten (12,5 cm / 15°), Mehrfachauswahl
- **Modellieren:** Extrudieren, Einrücken (Inset), Unterteilen, Fächern, Loop-Cut, Kante teilen/zusammenfallen, Glätten, Verschweißen, Symmetrisieren (X), Abtrennen, Punkte verbinden, Fläche aus Punkten füllen, Normalen umdrehen, Löschen, Objekt duplizieren/spiegeln, Ursprung unten mittig
- **Materialien:** Farben, Texturen direkt aus Pixel-Projekten (oder Bilddatei), scharf gefiltert; Box-Projektion für UVs (1 m = 1 Textur), Transparenz als Alpha-Maske
- **UV-Editor:** Textur mit den UVs der gewählten Flächen, live in 3D; Flächen per „Bereich“ auf eine Kachel legen (einzeln oder zusammen), verschieben, Eckpunkte ziehen, drehen, spiegeln, skalieren, auf Pixel einrasten; zwei Finger zoomen
- **Export:** **GLB (glTF 2.0)** mit eingebetteten Texturen, ein Knoten pro Objekt, optional Godot-Kollisions-Suffixe (`-col`, `-convcol`, `-colonly`)
- **Speichern:** automatisch (IndexedDB), Projektliste mit Vorschau, Projektdatei `.gameart3d.json`
- **Bedienung:** ein Finger dreht die Ansicht, zwei Finger verschieben/zoomen, antippen wählt aus; Tasten 1–4, G/R/S, L (Loop-Cut), E, I, A, F, Entf, Strg+D, Strg+Z/Y

## Speichern unter

Exporte und Projektdateien öffnen einen „Speichern unter“-Dialog, in dem du Ordner und Namen wählst (z. B. direkt den Godot-Projektordner). Der Browser merkt sich den zuletzt genutzten Ordner getrennt für Pixel-Exporte, 3D-Exporte und Projektdateien. Wo der Browser keinen solchen Dialog anbietet, erscheint das Teilen-Menü (Dateien-App, Drive …), sonst landet die Datei im Download-Ordner.

## In Godot verwenden

**3D:** Die `.glb` in den Projektordner legen, Godot 4 importiert sie als Szene. Für Pixel-Texturen Filter auf *Nearest* stellen (Material oder global, siehe Punkt 4).

**2D:**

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
  model3d/       3D-Modeler (Three.js, lazy geladen)
    model.ts       Datenmodell (Polygone mit UVs) + Dateiformat
    primitives.ts  Grundformen
    meshops.ts     reine Mesh-Operationen (Extrudieren, Inset, UV …)
    editor.ts      Zustand, Auswahl, Undo/Redo (ohne Three.js, getestet)
    geometry.ts    Polygone → flach schattierte BufferGeometry
    viewport.ts    Three.js-Szene, Orbit/Touch, Gizmo, Picking
    uvedit.ts      reine UV-Operationen
    uvpanel.ts     UV-Editor (Canvas, Touch)
    export.ts      GLB-Export für Godot
    app.ts         Oberfläche
```

## Veröffentlichen (GitHub Pages)

Der Workflow `.github/workflows/pages.yml` baut bei jedem Push auf `main` und veröffentlicht die App unter `https://<user>.github.io/gameart/`. Einmalig in den Repo-Einstellungen unter *Settings → Pages → Source* „GitHub Actions“ wählen. Danach die Seite am Handy öffnen und „Zum Startbildschirm hinzufügen“ – die App funktioniert dann auch offline.
