# Werkzeuge

Führe die npm-Befehle aus dem Hauptverzeichnis des Repositorys aus. Die Befehle bleiben durch die Gruppierung unverändert.

| Ordner | Inhalt | Einstieg |
| --- | --- | --- |
| [build](build/) | Abhängigkeiten vorbereiten, PDF-Bibliotheken kopieren, Texteditor bauen, Symbole und Update-Konfiguration erzeugen. | `npm run build`, `npm run desktop:pack` |
| [checks](checks/) | Syntax, Windows-Bedienung, Lesbarkeit und Funktionsprüfungen samt gemeinsamen Hilfen. | `npm run lint`, `npm run test:windows` |
| [release](release/) | Fertigen Installer entpacken und prüfen; geprüfte Dateien über einen GitHub-Entwurf veröffentlichen. | `npm run test:installer`, `npm run release` |
| [docs](docs/) | Vier Dokumentationsbilder mit fiktiven Briefdaten erzeugen. | `npm run docs:screenshots` |
| [preview](preview/) | Interne lokale Testvorschau. | `npm run serve` |

Die Fachprüfungen selbst liegen unter [tests](../tests/). Die historischen Prüfprogramme für das frühere Konto bleiben unter `checks/account-*.cjs`, `checks/sync-smoke.cjs` und `checks/cloud-integration.mjs` erhalten. Sie sind nicht gegen die lokale App ausführbar und gehören nicht zu den regulären Windows-Prüfungen; siehe [Konto und Abgleich](../docs/firebase-sync.md).

`build/build-text-tools.mjs` erzeugt auch `public/vendor/licenses/` neu aus den tatsächlich eingebundenen Paketen und den ergänzenden Lizenzquellen unter `ui/licenses/`. Überholte Kopien werden entfernt; eigene zusätzliche Lizenzquellen gehören nach `ui/licenses/`.
