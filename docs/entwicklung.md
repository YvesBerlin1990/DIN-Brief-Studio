# Entwicklung und Prüfabläufe

Das Repository enthält Quellcode und Veröffentlichungsziel der Windows-App. Die Quellcodeversion steht in `package.json`; `npm version` übernimmt sie automatisch in README, Badge und Doku.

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

Die Gestaltung steht in `src/renderer/styles/design-ink.css`: Tintenblau `#1f3a6b`, Ocker `#c8893a` und warmes Papierweiß. Überschriften verwenden Fraunces. `tools/build/create-app-icons.mjs` erzeugt die App-Symbole mit Briefbogen und Falzmarke.

## Lokal prüfen

| Befehl | Zweck |
| --- | --- |
| `npm test` | Alle Fachprüfungen lokal ausführen. |
| `npm run build` | Abhängigkeiten, PDF-Bibliotheken, Texteditor und Wörterbuch vorbereiten; Syntax und alle Fachprüfungen prüfen. |
| `npm run test:windows` | App neu erstellen und alle 13 Bereiche mit der echten Windows-.exe prüfen. |
| `npm run test:windows -- --ohne-build` | Dieselben Bereiche mit einer vorhandenen gepackten App prüfen. |
| `npm run desktop:dist` | Einen lokalen NSIS-Installer ohne Upload erstellen. |
| `npm run test:installer` | Fertigen Installer entpacken; Update-Ziel, `latest.yml`, SHA-512 und Blockmap prüfen. |

Die Windows-Prüfung deckt Grundfunktionen, Navigation, Briefübersicht, Vorlagen, Brieferstellung, Anschriften, Briefformen, Seitenumbruch, PDF-Text, Rechtschreibung, Anlagen, Wiederherstellung und Ablage ab. Am Ende steht eine Übersicht mit OK oder FEHLER für jeden Bereich.

Die Prüfungen verwenden eigene Testprofile. Die echte Ablage deiner installierten App wird nicht verwendet. In Testprofilen bleibt die automatische Updatesuche abgeschaltet. `test:installer` kontrolliert die tatsächliche `resources/app-update.yml` im Installer, nicht nur die Quellkonfiguration.

Bei Änderungen an `src/` vor Abschluss vollständig `npm run test:windows` ausführen. Bei reinen Dokumentationsänderungen reichen Build und die passenden gezielten Prüfungen.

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

Die zusätzlichen Varianten mit `:packaged` verwenden die zuvor erstellte Windows-App. Alle 13 Bereiche werden durch `test:windows` zusammengefasst.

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

## Nur lokal

Die App arbeitet ausschließlich lokal; Konto und Online-Abgleich wurden entfernt. Zusätzlich zur Content-Security-Policy blockiert `src/main/local-only.cjs` entfernte Anfragen der Briefsitzung. Programmupdates verwenden weiterhin die getrennte Sitzung von electron-updater. Die Windows-Grundprüfung testet beide Sitzungen gegen einen ausschließlich lokalen Prüfserver.

Nach dem Laden vorhandener lokaler Daten übernimmt `src/renderer/scripts/library/account-migration.js` frühere Konto-Briefe, Einzelentwürfe und reine Sammlungen (Adressen, Textbausteine, Briefköpfe, eigenes Wörterbuch). Die Originale bleiben unverändert. Beschädigte Quellen und fehlende Anlagen erhalten keinen Erfolgsmarker; ein Hinweis bleibt bis zum Schließen sichtbar. Die Übernahme wird beim nächsten Start erneut versucht. Stabile Kopie-IDs und Inhaltsvergleiche verhindern doppelte Übernahmen, auch nach einem Schreibfehler und bei Kopien aus der bisherigen Migration. Die Windows-Grundprüfung testet lokale Altdaten, Anlagen, beschädigte Quellen, Reparatur und Neustarts mit eigenen Testprofilen.

Die Installerprüfung liest zusätzlich `resources/app.asar`, vergleicht die tatsächliche App-Version und kontrolliert erforderliche Schutzmodule sowie das Fehlen früherer Konto-Module und Anmeldeschnittstellen. Gespeicherte Anmeldedaten und Abgleichstände werden beim App-Start gelöscht. Wie der frühere Online-Speicher gesperrt wird, steht unter [Abschaltung der früheren Online-Dienste](abschaltung-webversion/README.md).

## Projektstruktur und Testreste

Die Gliederung folgt der üblichen Aufteilung von Electron-Apps nach Prozessen: Hauptprozess, Preload-Skript und Oberfläche liegen getrennt unter `src/`. Nur der Hauptprozess hat Zugriff auf Dateisystem und Windows; die Oberfläche erreicht ihn ausschließlich über die schmale Schnittstelle im Preload-Skript.

```text
.github/                  Issue- und Pull-Request-Vorlagen, manuell startbare Workflows
src/                      Alles, was in die App gepackt wird
  main/                   Hauptprozess: Fenster, Menü, Dateidialoge, Updates, SQLite-Datenbank
  preload/                Sichere Brücke zwischen Oberfläche und Hauptprozess (desktopBridge)
  renderer/               Oberfläche
    index.html, app.js    Einstieg: Seitenaufbau und Steuerung
    scripts/letter/       Briefaufbau nach DIN 5008, Seitenumbruch, Brieftext, Vorlagen, Anschriften
    scripts/library/      Ablage, Fassungen, Speicher, Dateien, Bearbeitungsstand
    scripts/export/       PDF- und Word-Ausgabe
    scripts/ui/           Bedienelemente: Editor, Rechtschreibung, Vorschau, Vorlagenseite, Ablage
    styles/               Stylesheets (Reihenfolge der Einbindung in index.html beachten)
    icons/                App-Symbole
    assets/               Schriften und Wörterbuch
    vendor/               Erzeugte Bibliotheken und Lizenztexte; nicht von Hand ändern
tests/                    Fachprüfungen (node --test) und fiktive Testdaten
tools/                    Entwicklerwerkzeuge, nicht Teil der App
  build/                  Abhängigkeiten, Bibliotheken, Symbole, Update-Konfiguration
    bundles/              Quellen für Texteditor, Rechtschreibung und ergänzende Lizenztexte
  checks/                 Syntax- und Bedienungsprüfungen samt gemeinsamer Hilfen
  release/                Installer-Prüfung und GitHub-Veröffentlichung
  docs/                   Dokumentationsbilder
  preview/                Interne Testvorschau
docs/                     Anleitung, Entwicklung, Veröffentlichung, Badges und Bilder
build/                    Erzeugte Build-Ressourcen für electron-builder (App-Symbol); nicht in Git
release/                  Erzeugte Installer und gepackte App; nicht in Git
tmp/                      Vorübergehende Testdateien; nicht in Git
```

Im Hauptverzeichnis liegen nur noch Projektdateien: `package.json` und `package-lock.json`, `README.md`, `CONTRIBUTING.md`, `THIRD_PARTY_NOTICES.md` sowie `.gitattributes` und `.gitignore`.

Entferne abgeschlossene Testablagen und lokale Build-Ausgaben nach der Prüfung. Installer und Zugangsschlüssel gehören nicht in den Quellcode. Echte Briefdaten liegen außerhalb des Repositorys.

Die [Werkzeugübersicht](../tools/README.md) und die [Dokumentationsübersicht](README.md) gruppieren die Einstiegspunkte nach Aufgabe.

## Vorbereitete Abhängigkeiten

Nanoid 3.3.18 und Minimatch 11.0.1 sind festgelegt. Die älteren Hunspell-Bindings erwarten einen anderen Nanoid-Import. `tools/build/prepare-dependencies.mjs` passt ausschließlich diesen Import in den festgelegten Hunspell- und Loader-Versionen an. Das läuft nach `npm ci` und vor dem Build, ist wiederholbar und meldet unerwartete Versionswechsel. Die Rechtschreibprüfung wird mit dem tatsächlichen Wörterbuch geprüft.
