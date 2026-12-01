# Drittanbieter-Hinweise

DIN-Brief Studio verwendet Bibliotheken, Schriften und ein deutsches Wörterbuch. Die zugehörigen Hinweise sind Teil des Projekts und werden bei der Erstellung eingebunden. In der installierten App öffnet Hilfe → Lizenzen anzeigen den Ordner `Lizenzen` mit `Programme` (Bibliotheken), `Woerterbuch`, `Schriften` und `Hinweise.md`.

| Bestandteil | Hinweise und Quellen |
| --- | --- |
| PDF-Erstellung | [pdf-lib](https://github.com/Hopding/pdf-lib) und die [fontkit-Anpassung](https://github.com/Hopding/fontkit) samt eingebauter Module (@pdf-lib/standard-fonts, @pdf-lib/upng, pako, tslib); Lizenztexte je Paket in [public/vendor/licenses](public/vendor/licenses/), Übersicht in den [lokalen Auslieferungshinweisen](public/vendor/NOTICE.md). |
| Textbearbeitung | ProseMirror und weitere JavaScript-Module; [mitgelieferte Lizenztexte](public/vendor/licenses/). |
| Rechtschreibprüfung | Hunspell und JavaScript-Bindings; [Hunspell-Hinweise](public/vendor/licenses/Hunspell.txt) mit dem MPL-1.1-Text in [hunspell-COPYING.MPL.txt](public/vendor/licenses/hunspell-COPYING.MPL.txt). |
| Deutsches Wörterbuch | igerman98; [Lizenz und Hinweise](public/assets/dictionaries/LICENSE.txt). Die Quelldateien liegen im selben Ordner. |
| Briefschriften | [Source Sans 3](public/assets/fonts/source-sans-3-OFL.txt), [Source Serif 4](public/assets/fonts/source-serif-4-OFL.txt) und [Fraunces](public/assets/fonts/fraunces-OFL.txt). |
| Windows-Laufzeit | [Electron](https://github.com/electron/electron); die Laufzeit bringt ihre eigenen Hinweise mit (`LICENSE.electron.txt` und `LICENSES.chromium.html` im Programmordner). |
| Automatische Updates | [electron-updater](https://github.com/electron-userland/electron-builder), Version 6.8.11, MIT-Lizenz, samt seiner mitgelieferten Abhängigkeiten (MIT, ISC, BlueOak-1.0.0, Python-2.0); Lizenztexte je Paket in [public/vendor/licenses](public/vendor/licenses/). |

Für das Gesamtprojekt wird mit dieser Datei keine zusätzliche Lizenz erteilt. Im Repository ist derzeit keine eigene Open-Source-Lizenz festgelegt.
