# Wallpaper v2

Wallpaper-Galerie für Desktop und Handy. Jedes Bild und jedes Pack in `assets/` erscheint automatisch auf der Seite, ohne Code anzufassen.

## Bilder und Packs hinzufügen

```text
assets/
  Minecraft Cozy Scenes/          ← Ordner = Pack
    beach_3840x2160.png           ← Desktop-Variante
    beach_1140x2560.png           ← Handy-Variante, wird mit der oberen zu einem Motiv zusammengefasst
  Nebel.jpg                       ← Bilder direkt in assets landen im Pack „Sammlung“
```

- Jeder direkte Unterordner von `assets` ist ein Pack. Unterordner darin gehören zum selben Pack.
- Dateien, die sich nur durch eine Größen- oder Geräteangabe am Ende unterscheiden (`_3840x2160`, `_9x16`, `-mobile`, `-desktop`, `_4k`, `-hoch`, `-quer` …), werden zu einem Motiv mit mehreren Dateien zusammengefasst.
- Unterstützt: JPG, PNG, WebP, AVIF, GIF, TIFF. Versteckte Dateien und Ordner (mit Punkt am Anfang) werden ignoriert.
- Nach dem Push auf `main` baut GitHub Actions die Seite neu: Vorschaubilder, Farben, Seitenverhältnisse und ZIP-Packs werden automatisch erzeugt.

### Mit dem portablen Windows-Programm

1. **Wallpaper Upload.bat** direkt in diesem Projektordner doppelklicken. Der Starter und der Unterordner uploader gehören zusammen; eine Installation ist nicht nötig. Die vorhandene EXE bleibt als zusätzlicher Starter verwendbar.
2. Einen Packnamen eingeben oder ein vorhandenes Pack auswählen.
3. Bilder, einen ganzen Ordner oder Dateien per Drag-and-drop hinzufügen.
4. **Hochladen** drücken. Das Programm kopiert die Originale nach assets, erstellt einen Commit als Labtoso und pusht zu diesem Repo. GitHub Pages baut daraus automatisch die Seite neu.

Das Fenster nutzt durchgehend Darkmode: links Pack und Projekt, rechts eine Bilderliste mit Vorschauen, unten Upload-Status und Hauptaktion. Die ausführlichen Details sind einklappbar. Dateien lassen sich einzeln aus der Auswahl entfernen; dabei werden keine Originaldateien gelöscht.

Git for Windows und GitHub CLI müssen vorhanden sein; die vorhandene Anmeldung als Labtoso wird genutzt. Das Projekt ist voreingestellt und kann bei Bedarf über „Projekt ändern …“ geändert werden. „Nur lokal hinzufügen“ kopiert ohne Veröffentlichung.

Die 25-MiB-Grenze des GitHub-Web-Uploads entfällt beim Git-Upload; normale GitHub-Repos erlauben bis 100 MiB je Datei. Größere Einzelbilder werden vor dem Kopieren gemeldet, nicht still verkleinert. Ganze Packs dürfen aus vielen Bildern bestehen. [GitHub-Dateilimits](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)

Vor Veröffentlichungen wird eine lokale Sicherung unter _old erstellt. Unterschiedliche Dateien mit gleichem Namen bekommen einen Zusatz, statt vorhandene Dateien zu überschreiben. Nur ausgewählte Bilder werden committed; fremde vorgemerkte Änderungen bleiben erhalten. Andere lokale, noch nicht veröffentlichte Commits stoppen den Upload mit einer Meldung.

Quellcode und wiederholbarer Windows-Build liegen in uploader. Optional neu bauen:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uploader\Build-Upload.ps1
```

### Titel, Urheber und Lizenz (optional)

Eine `sources.json` im Pack-Ordner (oder direkt in `assets/`) überschreibt die automatisch erzeugten Angaben:

```json
{
  "beach_3840x2160.png": {
    "title": "Strand am Abend",
    "author": "Name",
    "url": "https://example.com/original",
    "license": "Lizenzname",
    "licenseUrl": "https://example.com/lizenz",
    "tags": ["sonnenuntergang", "wasser"]
  }
}
```

Ohne Angabe wird der Titel aus dem Dateinamen gebildet (Wörter wie „wallpaper“ und der Packname fallen weg).

## Funktionen

- Startseite: Alle Motive landen auf einem Stapel und werden zu einer Collage ausgeteilt, die der Maus folgt und beim Scrollen auseinanderdriftet. Darunter werden die Packs gewählt, der Stapel mischt sich dann neu. „Neu mischen“ teilt noch einmal aus. Danach bewegt sich die Collage ständig weiter: Karten schweben, weichen der Maus aus, neigen sich zu ihr und tauschen ab und zu die Plätze.
- Filter nach Format (Desktop, Handy), Farbe und Sortierung (Pack, A–Z, Pixel, Farbe). Filter und Suche stehen in der URL und lassen sich teilen.
- Suche über Titel, Pack, Farbe, Auflösung, Urheber und Tags. Taste `/` springt in die Suche.
- Bildansicht mit Vorschau in hoher Auflösung, Pfeiltasten oder Wischen zum Blättern, `Esc` schließt.
- Download mit Optionen: Datei-Variante, Format (Original, Smartphone, Desktop, 4:3), Auflösung (je Format drei Stufen), Füllen oder Einpassen, Ausschnitt frei verschiebbar (ziehen, antippen) und vergrößerbar (Regler, Mausrad, zwei Finger), Dateityp (Original, JPG, PNG, WebP). Taste `D` lädt herunter.
- Ganze Packs als ZIP in Originalqualität oder im Browser in gewünschter Größe und Format erzeugt.
- Alle Animationen laufen mit GSAP (Flip, SplitText, Draggable, Inertia, ScrollTrigger): Karten lassen sich mit der Maus werfen, die Collage kippt beim Scrollen nach hinten weg, Filterwechsel ordnen die Bilder fließend um, Bildansicht öffnet direkt aus dem Vorschaubild.
- Dunkler und heller Modus, folgt standardmäßig der Systemeinstellung.
- Impressum-Link im Footer, in der Bildansicht und im Pack-Dialog.

## Lokal starten

Node.js 20 oder neuer.

```sh
npm install
npm run dev     # baut, startet http://127.0.0.1:4173 und baut bei Änderungen in assets/ neu
npm test
npm run build   # erzeugt dist/
```

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `index.html`, `src/` | Seite, Styles, Logik, Schriften |
| `scripts/catalog.mjs` | Erkennt Packs, Motive und Varianten in `assets/` |
| `scripts/build.mjs` | Vorschaubilder (sharp), Farben, ZIP-Packs, `manifest.json` → `dist/` |
| `scripts/dev.mjs` | Lokale Vorschau mit automatischem Neubau |
| `uploader/` | Windows-Upload-Programm |

Animation: [GSAP](https://gsap.com) (kostenlose Standardlizenz), lokal ausgeliefert aus `node_modules`.

Schriften: Shantell Sans (handgeschriebene Druckschrift) und IBM Plex Mono, beide unter SIL Open Font License (Lizenztexte in `src/fonts/`).

## Bildrechte

Die Fotografien im Pack „Sammlung“ stammen von Unsplash, bezogen über Lorem Picsum. Urheber und Originalquellen stehen in `assets/sources.json` und in der Bildansicht. Es gilt die [Unsplash-Lizenz](https://unsplash.com/license).
