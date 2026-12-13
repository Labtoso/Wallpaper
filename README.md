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
- Nach dem Push auf `main` baut GitHub Actions die Seite neu: Vorschaubilder, Farben und Seitenverhältnisse werden automatisch erzeugt. Pack-ZIPs erstellt der Browser beim Download aus den unveränderten Originalen, damit das Pages-Deployment nicht jedes Bild doppelt enthält.

- Auf [wallpaper.labtoso.de/admin/](https://wallpaper.labtoso.de/admin/) kannst du im Browser unter **Hochladen** Bilder als Einzelbilder, neues Pack oder Ergänzung auswählen und dann **Jetzt veröffentlichen**. **Build verfolgen** zeigt den Status. Scheitert der erste Pages-Lauf, startet GitHub automatisch einmal einen frischen Build, solange kein neuerer Commit auf `main` liegt. Die bisherige Website bleibt bei einem Fehler online.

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

- Startseite: Startanimation nach Wahl in der Verwaltung (Standard: Raster-Wand, deren Spalten im Takt weiterrücken). Darunter Ordner und Packs, danach alle Bilder.
- Filter nach Format (Desktop, Handy), Farbe und Sortierung (Pack, A–Z, Pixel, Farbe). Filter und Suche stehen in der URL und lassen sich teilen.
- Suche über Titel, Pack, Farbe, Auflösung, Urheber und Tags. Taste `/` springt in die Suche.
- Bildansicht mit Vorschau in hoher Auflösung, Pfeiltasten oder Wischen zum Blättern, `Esc` schließt.
- Download mit Optionen: Datei-Variante, Format (Original, Smartphone, Desktop, 4:3), Auflösung (je Format drei Stufen), Füllen oder Einpassen, Ausschnitt frei verschiebbar (ziehen, antippen) und vergrößerbar (Regler, Mausrad, zwei Finger), Dateityp (Original, JPG, PNG, WebP). Taste `D` lädt herunter.
- Ganze Packs als ZIP in Originalqualität oder im Browser in gewünschter Größe und Format erzeugt.
- Alle Animationen laufen mit GSAP (Flip, SplitText, Draggable, Inertia, ScrollTrigger): Karten lassen sich mit der Maus werfen, die Collage kippt beim Scrollen nach hinten weg, Filterwechsel ordnen die Bilder fließend um, Bildansicht öffnet direkt aus dem Vorschaubild.
- Dunkler und heller Modus, folgt standardmäßig der Systemeinstellung.
- Impressum-Link im Footer, in der Bildansicht und im Pack-Dialog.

## Verwaltung unter /admin

`wallpaper.labtoso.de/admin` ist nirgends verlinkt, steht nicht in der Sitemap und trägt `noindex`. In `robots.txt` steht der Pfad absichtlich nicht, weil diese Datei öffentlich ist und ihn sonst verraten würde.

**Anmelden:** Die Seite ist statisch, deshalb gibt es keinen eigenen Server. Angemeldet wird mit einem Fine-grained Token des GitHub-Kontos Labtoso:

1. Auf /admin „Bei GitHub erzeugen“ drücken. Name, Ablauf (90 Tage) und Rechte (`Contents: Read and write`, `Actions: Read`) sind vorausgefüllt.
2. Bei „Repository access“ „Only select repositories“ → `labtoso/wallpaper` wählen, Token erzeugen, auf /admin einfügen.
3. „Auf diesem Gerät merken“ (vorausgewählt): Der Token wird mit AES-256-GCM verschlüsselt im Browser abgelegt. Der Schlüssel wird im Browser als nicht exportierbar erzeugt und liegt in IndexedDB; er lässt sich nicht auslesen, eine kopierte Sicherung ist auf einem anderen Gerät wertlos. Danach öffnet sich /admin ohne Eingabe. „Abmelden“ löscht Token und Schlüssel. Ohne Merken verschwindet der Token beim Schließen des Tabs.

   Grenze: Wer dieses entsperrte Gerät mit diesem Browserprofil benutzt, kommt hinein. Dafür schützt nur die Gerätesperre (Windows-Anmeldung, Handy-PIN).

Bei jeder Anmeldung prüft die Seite über die GitHub-API, dass der Token zur Konto-ID 235880825 (Labtoso) gehört und Schreibrecht hat. Den eigentlichen Schutz liefert GitHub selbst: Ohne Schreibrecht auf das Repository kann niemand etwas ändern, egal was im Browser passiert. Die Seite enthält keinen Token. Ohne gemerktes Gerät sperrt sich die Verwaltung nach 30 Minuten ohne Eingabe.

**Funktionen:**

- Hochladen: neues Pack, Bilder zu einem Pack, Einzelbilder. Vorschau, Desktop- und Handy-Version werden automatisch zu einem Motiv gruppiert, Cover wählbar, Größenprüfung (GitHub-Grenze 100 MB je Datei).
- Benennung nach Schema (`{pack}-{nr}`, `{titel}`, `{datum}`, `{kategorie}` …) mit Live-Vorschau der neuen Dateinamen, Titel-Schema oder Titel je Bild.
- Packs: Ordner (Kategorie) mit Unterordnern, Beschreibung, Tags, Credits (Rolle, Name, Link, Notiz), Herkunft, Lizenz, Kopfbereich der Pack-Seite, Galerie-Ansicht, Bildtitel, eigene Akzentfarbe, „nicht gelistet“, Hervorheben. Umbenennen, Bilder entfernen, Pack löschen.
- Ordner: beliebig tief verschachtelt, Reihenfolge, Adresse, Beschreibung, Farbe. Jeder Ordner hat eine Seite unter `/kategorie/<pfad>/`.
- Design & Seite mit Live-Vorschau (Desktop/Handy): Startanimation (Raster-Wand, 3D-Karussell, Collage, ohne), Tempo, Höhe, Untertitel, hervorgehobenes Pack, Akzentfarbe, Standard-Darstellung, Hell/Dunkel-Schalter, Schrift, Ecken, Filmkorn, Galerie-Ansicht (Kontaktbogen, Raster, Mauerwerk, Filmstreifen), Bildgröße, Bildtitel, Hover-Effekt, Standard-Sortierung, Filterleiste, Ordner-Look (Bilderstapel, Mappe, Kacheln, Liste), Pack-Kopf (Banner, Geteilt, Mosaik, Minimal), Credits, weitere Packs, ZIP-Downloads, Zuschneiden, Hinweisleiste, „Neu“-Badge, Seitentitel und Beschreibung für Suchmaschinen.
- Alle Änderungen sammeln sich unten in einer Leiste und gehen mit einem Commit live. Die Commit-Nachricht ist optional; leer wird sie aus den Änderungen erzeugt („Pack „X“ mit 12 Bilder in Minecraft › Collectibles hinzugefügt“). Commits laufen unter der Identität github-actions[bot].
- Verlauf mit Build-Status, Sicherheit mit Ablaufdatum des Tokens.
- Bildtitel beim Hochladen: kostenlose KI (CLIP ViT-B/16, läuft im Browser, Modell wird beim Build nach /ai/ gelegt) erkennt erst das Spiel, dann z. B. das Minecraft-Biom, und vergibt einen englischen Titel (Vokabular in scripts/ai-labels.mjs); gleiche Titel werden vorne nummeriert (01, 02 …); im Pack gibt es „✦ KI-Titel“, um ausgewählte vorhandene Bilder neu benennen zu lassen (Vorschau vor dem Übernehmen); alternativ Originalname, aufgeräumter Dateiname oder eigenes Schema mit {ki}.
- Live-Seite: zeigt die veröffentlichte Seite (oder mit noch nicht veröffentlichten Änderungen) in Desktop-, Tablet- oder Handy-Größe, mit Build-Status und automatischem Neuladen nach dem Build.
- Am Handy sind die Bereiche in vier große Tabs gruppiert (Start, Inhalte, Seite, Konto), mit großen Unter-Tabs oben. Die Design-Einstellungen sind dort in vier Kategorien aufgeteilt (Start & Look, Galerie & Packs, Ordner, Extras).

Alles, was nicht aus Bildern besteht, liegt in `content/site.json` und wird beim Build in `manifest.json` übernommen.

## Adressen

| Adresse | Inhalt |
| --- | --- |
| `/` | Startseite mit Animation, Ordnern und allen Bildern |
| `/pack/<name>/` | Pack-Seite mit Kopfbereich, Credits, ZIP |
| `/kategorie/<pfad>/` | Ordner mit Unterordnern und Packs |
| `/admin/` | Verwaltung |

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
| `scripts/pages.mjs` | HTML je Pack und Ordner, 404, `robots.txt`, `sitemap.xml` |
| `src/shared.js` | Einstellungen, Ordner, Benennung, Commit-Texte (Seite, Verwaltung, Build) |
| `src/intro-*.js` | Die drei Startanimationen |
| `admin/`, `src/admin/` | Verwaltung |
| `content/site.json` | Einstellungen, Ordner, Pack-Angaben |
| `scripts/dev.mjs` | Lokale Vorschau mit automatischem Neubau |
| `uploader/` | Windows-Upload-Programm |

Animation: [GSAP](https://gsap.com) (kostenlose Standardlizenz), lokal ausgeliefert aus `node_modules`.

Schriften: Shantell Sans (handgeschriebene Druckschrift) und IBM Plex Mono, beide unter SIL Open Font License (Lizenztexte in `src/fonts/`).

## Bildrechte

Die Fotografien im Pack „Sammlung“ stammen von Unsplash, bezogen über Lorem Picsum. Urheber und Originalquellen stehen in `assets/sources.json` und in der Bildansicht. Es gilt die [Unsplash-Lizenz](https://unsplash.com/license).
