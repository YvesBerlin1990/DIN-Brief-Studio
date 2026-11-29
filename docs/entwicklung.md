# Entwicklung und Prüfabläufe

Das Repository enthält Quellcode und Veröffentlichungsziel der Windows-App. Die aktuelle Quellcodeversion ist **0.12.0**. Der Upload dieser Version steht noch aus; den Stand zeigt die [README](../README.md#installieren).

## Voraussetzungen

- Node.js 24 mit npm und Git.
- Windows 11 x64 für App und Installer.
- Microsoft Edge für interne Bedienungsprüfungen und Dokumentationsbilder.
- GitHub CLI (`gh`) für das Veröffentlichen bereits geprüfter Dateien.

## Aus dem Quellcode starten

```powershell
git clone https://github.com/YvesBerlin1990/DIN-Brief-Studio.git
cd DIN-Brief-Studio
npm ci
npm run build
npm run desktop
```

Die Gestaltung steht in `public/design-ink.css`: Tintenblau `#1f3a6b`, Ocker `#c8893a` und warmes Papierweiß. Überschriften verwenden Fraunces. `tools/build/create-app-icons.mjs` erzeugt die App-Symbole mit Briefbogen und Falzmarke.

## Lokal prüfen

| Befehl | Zweck |
| --- | --- |
| `npm test` | Alle 143 Fachprüfungen lokal ausführen. |
| `npm run build` | Abhängigkeiten, PDF-Bibliotheken, Texteditor und Wörterbuch vorbereiten; Syntax und alle Fachprüfungen prüfen. |
| `npm run test:windows` | App neu erstellen und alle 13 Bereiche mit der echten Windows-.exe prüfen. |
| `npm run test:windows -- --ohne-build` | Dieselben Bereiche mit einer vorhandenen gepackten App prüfen. |
| `npm run desktop:dist` | Einen lokalen NSIS-Installer ohne Upload erstellen. |
| `npm run test:installer` | Fertigen Installer entpacken; Update-Ziel, `latest.yml`, SHA-512 und Blockmap prüfen. |

Die Windows-Prüfung deckt Grundfunktionen, Navigation, Briefübersicht, Vorlagen, Brieferstellung, Anschriften, Briefformen, Seitenumbruch, PDF-Text, Rechtschreibung, Anlagen, Wiederherstellung und Ablage ab. Am Ende steht eine Übersicht mit OK oder FEHLER für jeden Bereich.

Die Prüfungen verwenden eigene Testprofile. Die echte Ablage deiner installierten App wird nicht verwendet. In Testprofilen bleibt die automatische Updatesuche abgeschaltet. `test:installer` kontrolliert die tatsächliche `resources/app-update.yml` im Installer, nicht nur die Quellkonfiguration.

Bei Änderungen an `public/` oder `desktop/` vor Abschluss vollständig `npm run test:windows` ausführen. Bei reinen Dokumentationsänderungen reichen Build und die passenden gezielten Prüfungen.

## Interne Testvorschau

```powershell
npm run serve
```

Der Server bindet standardmäßig nur an `http://127.0.0.1:4173`. Diese Browser-Vorschau dient internen Prüfungen und ist kein veröffentlichtes Produkt. Beende den Server nach der Arbeit mit Strg + C.

Bei laufender Vorschau stehen unter anderem folgende Prüfungen bereit:

| Befehl | Bereich |
| --- | --- |
| `npm run test:navigation` | Öffnen, Ablage, Fassungen, Papierkorb und Sicherungen. |
| `npm run test:library-layout` | Briefübersicht, Briefauszug, Suche und Fenstergrößen. |
| `npm run test:templates` | Vorlagen, Textbausteine und Briefköpfe. |
| `npm run test:creation` | Drei Schritte bis zur Ausgabe und gezieltes Bearbeiten offener Prüfpunkte. |
| `npm run test:standards` | Form A und B, lange Anschriften und Nummernübernahme. |
| `npm run test:pagination` | Mehrseitige Briefe und Seitenumbrüche. |
| `npm run test:pdf-copy` | Kopierbarer PDF-Text und Schriftstile. |
| `npm run audit:ui` | Lesbarkeit und abgeschnittene Inhalte bei unterschiedlichen Fenstergrößen. |

Die zusätzlichen Varianten mit `:packaged` verwenden die zuvor erstellte Windows-App. Alle 13 Varianten werden durch `test:windows` zusammengefasst.

## Screenshots erneuern

Starte die interne Vorschau in einem zweiten PowerShell-Fenster und führe dann aus:

```powershell
npm run docs:screenshots
```

Das Programm verwendet Microsoft Edge in einem isolierten Kontext und ausschließlich fiktive Briefdaten. Es erneuert vier Bilder unter `docs/screenshots/`: `meine-briefe.png`, `schreiben.png`, `fertigstellen.png` und `vorlagen.png`. Für Fertigstellen wird ausdrücklich ein bereiter Brief geprüft. Sieh alle Bilder an und prüfe Gestaltung, Fehlermeldungen und abgeschnittene Texte. Beende anschließend den Testserver.

## Installer und Veröffentlichung

Lokale Builds veröffentlichen nie automatisch. `desktop:pack` erstellt die gepackte App, `desktop:dist` den Installer unter `release/`. Der Build-Hook `tools/build/prepare-update-config.cjs` schreibt die öffentliche Update-Konfiguration auch beim Verzeichnis-Build.

`npm run release` prüft zuerst die Windows-App, erstellt danach den Installer ohne Upload und kontrolliert seinen Inhalt. Die GitHub CLI lädt die geprüften Dateien in einen Entwurf; erst nach Kontrolle aller drei Dateien wird er veröffentlicht. Der Token bleibt eine Umgebungsvariable der PowerShell-Sitzung. [Vollständiger Ablauf](veroeffentlichen.md).

## GitHub Actions

Beide Workflows sind vorübergehend nur manuell auslösbar. Die verbindlichen Prüfungen laufen lokal mit `npm run build` und `npm run test:windows`. Starte keine Actions-Läufe als Ersatz für fehlende lokale Prüfungen.

## Dauerhaft lokaler Betrieb

Die App startet ohne Anmeldung direkt im lokalen Arbeitsbereich. `public/local-migration.js` kopiert frühere lokal gespeicherte Ablagen einschließlich Anlagen und Metadaten, ohne die Originale zu verändern. Ein Marker und stabile Kopie-IDs schützen vor Doppelungen bei einem erneuten Versuch.

`desktop/local-only.cjs` sperrt alle entfernten Anfragen der Standardsitzung. Die Content Security Policy erlaubt Verbindungen nur zur eigenen lokalen Herkunft. Die Firebase- und Authentifizierungs-Module sowie die frühere Sitzungsentschlüsselung sind in `build.files` ausdrücklich ausgeschlossen. In der Preload-Schnittstelle gibt es keine Anmeldung oder Sitzungsverwaltung mehr.

electron-updater nutzt seine eigene Sitzung `electron-updater`; die lokale Netzsperre betrifft diese Programmupdates nicht. Der Windows-Grundfunktionstest prüft die tatsächliche Netzsperre, die entfernten IPC-Schnittstellen und das Fehlen der Cloud-Dateien im gepackten App-Archiv.

Die erhaltenen Konto-/Abgleich-Module und Prüfprogramme gehören zum historischen Quellcode-Bestand. Die aktuelle App bietet keinen Schalter zu ihrer Aktivierung. Firebase-Regeln und -Konfigurationen werden für diese Umstellung weder geändert noch veröffentlicht. Siehe [historische Firebase-Dateien](firebase-sync.md) und [lokale Datenhaltung](lokal-speichern.md).

## Projektstruktur und Testreste

```text
desktop/    Windows-Fenster, Updates und lokale Datenbank
public/     Oberfläche, Briefberechnung, PDF und Word
ui/         Texteditor und Rechtschreibprüfung
tests/      Fachprüfungen und fiktive Testdaten
tools/
  build/    Abhängigkeiten, Bibliotheken, Texteditor, Symbole und Update-Konfiguration
  checks/   Syntax und Bedienungsprüfungen einschließlich gemeinsamer Hilfen
  release/  Installer-Prüfung und GitHub-Veröffentlichung
  docs/     Dokumentationsbilder
  preview/  Interne Testvorschau
docs/       Anleitung, technische Dokumentation, Badges und Bilder
tmp/        Vorübergehende Testdateien; nicht in Git
release/    Vorübergehende Build-Ausgaben; nicht in Git
```

Entferne abgeschlossene Testablagen und lokale Build-Ausgaben nach der Prüfung. Installer und Zugangsschlüssel gehören nicht in den Quellcode. Echte Briefdaten liegen außerhalb des Repositorys.

Die [Werkzeugübersicht](../tools/README.md) und die [Dokumentationsübersicht](README.md) gruppieren die Einstiegspunkte nach Aufgabe. Die Firebase-Konfigurationen, Regeln und `.firebaserc` bleiben im Hauptverzeichnis, damit das aufbewahrte Konto-/Abgleich-System seine bisherigen Konfigurationspfade behält.

## Vorbereitete Abhängigkeiten

Nanoid 3.3.18 und Minimatch 11.0.1 sind festgelegt. Die älteren Hunspell-Bindings erwarten einen anderen Nanoid-Import. `tools/build/prepare-dependencies.mjs` passt ausschließlich diesen Import in den festgelegten Hunspell- und Loader-Versionen an. Das läuft nach `npm ci` und vor dem Build, ist wiederholbar und meldet unerwartete Versionswechsel. Die Rechtschreibprüfung wird mit dem tatsächlichen Wörterbuch geprüft.
