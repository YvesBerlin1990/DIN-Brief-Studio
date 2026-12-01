# Drittanbieter-Hinweise

Die lokal ausgelieferten PDF-Bibliotheken werden ausschließlich für den PDF-Export verwendet:

- pdf-lib 1.17.1, Copyright (c) 2019 Andrew Dillon, MIT-Lizenz
- @pdf-lib/fontkit 1.1.1, abgeleitet von fontkit (Devon Govett), MIT-Lizenz
- darin enthalten: @pdf-lib/standard-fonts und @pdf-lib/upng (MIT), pako (MIT und Zlib) sowie tslib (0BSD; die in pdf-lib eingebauten älteren tslib-Hilfsfunktionen unter Apache-2.0)

Die vollständigen Lizenztexte liegen je Paket als Name-Version.txt bei (installierte App: Lizenzen/Programme, Quellcode: src/renderer/vendor/licenses), der Apache-2.0-Text als tslib-Apache-2.0.txt.

## Textgestaltung und Rechtschreibung

ProseMirror und die JavaScript-Bindings von Hunspell stehen unter MIT-Lizenzen. Der Hunspell-Kern wird unter MPL 1.1 verwendet (Hunspell.txt und hunspell-COPYING.MPL.txt). Das deutsche Wörterbuch (igerman98, Björn Jacke) wird mit seinen unveränderten Quelldateien und der GPL-3.0-Lizenz ausgeliefert. Source Sans 3 und Source Serif 4 von Adobe sowie Fraunces werden unter der SIL Open Font License ausgeliefert.

## Automatische Updates

electron-updater 6.8.11 (MIT-Lizenz) und seine mitgelieferten Abhängigkeiten stehen unter MIT-, ISC-, BlueOak-1.0.0- und Python-2.0-Lizenzen; jede Lizenzdatei liegt einzeln bei.

## Wo die Lizenztexte liegen

| Inhalt | Installierte App (Hilfe → Lizenzen anzeigen) | Quellcode |
| --- | --- | --- |
| Diese Hinweise | Lizenzen/Hinweise.md | src/renderer/vendor/NOTICE.md |
| Programmbibliotheken, je Paket als Name-Version.txt | Lizenzen/Programme | src/renderer/vendor/licenses |
| Deutsches Wörterbuch mit Quelldateien und GPL-3.0 | Lizenzen/Woerterbuch | src/renderer/assets/dictionaries |
| Schriften (SIL Open Font License) | Lizenzen/Schriften | src/renderer/assets/fonts |
| Electron und Chromium | LICENSE.electron.txt und LICENSES.chromium.html im Programmordner | im npm-Paket electron |
