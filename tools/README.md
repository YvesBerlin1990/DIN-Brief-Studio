# Werkzeuge

Führe die npm-Befehle aus dem Hauptverzeichnis des Repositorys aus. Die Befehle bleiben durch die Gruppierung unverändert.

| Ordner | Inhalt | Einstieg |
| --- | --- | --- |
| [build](build/) | Abhängigkeiten vorbereiten, PDF-Bibliotheken kopieren, Texteditor und Rechtschreibung aus `build/bundles/` bauen, Symbole und Update-Konfiguration erzeugen. | `npm run build`, `npm run desktop:pack` |
| [checks](checks/) | Syntax, Windows-Bedienung, Lesbarkeit und Funktionsprüfungen samt gemeinsamen Hilfen. | `npm run lint`, `npm run test:windows` |
| [release](release/) | Fertigen Installer entpacken und prüfen; geprüfte Dateien über einen GitHub-Entwurf veröffentlichen. | `npm run test:installer`, `npm run release` |
| [docs](docs/) | Vier Dokumentationsbilder mit fiktiven Briefdaten erzeugen. | `npm run docs:screenshots` |
| [preview](preview/) | Interne lokale Testvorschau. | `npm run serve` |

Die Fachprüfungen selbst liegen unter [tests](../tests/).

`build/build-text-tools.mjs` erzeugt auch `src/renderer/vendor/licenses/` neu aus den tatsächlich eingebundenen Paketen und den ergänzenden Lizenzquellen unter `build/bundles/licenses/`. Überholte Kopien werden entfernt; eigene zusätzliche Lizenzquellen gehören nach `build/bundles/licenses/`; Ersatztexte für Pakete ohne eigene Lizenzdatei nach `build/bundles/licenses/ersatz/`.
