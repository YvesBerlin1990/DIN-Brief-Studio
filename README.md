# DIN-Brief Studio

Lokale Web-App zum Erstellen einfacher DIN-Briefe für A4-Druck und Fensterumschlag.

## Struktur

```text
public/                 Website-Dateien für App und Firebase Hosting
server.mjs              Lokaler Entwicklungsserver
DIN-Brief-Studio-*.vbs  Starten/Beenden ohne Konsolenfenster
DIN-Brief-Studio-*.bat  Start mit sichtbarer Konsole
docs/                   Hosting- und Projektdokumentation
tools/recipe-import/    Separates Importwerkzeug für Rezeptdateien
```

## Start

Beim ersten Start beziehungsweise nach Änderungen:

```powershell
npm install
npm run build
```

Ohne schwarzes Fenster:

```text
DIN-Brief-Studio-starten.vbs
```

Zum Beenden des Hintergrundservers:

```text
DIN-Brief-Studio-beenden.vbs
```

Alternativ mit sichtbarem Konsolenfenster:

```powershell
npm run serve
```

Danach im Browser öffnen:

```text
http://127.0.0.1:4173
```

## Qualität und Deployment

```powershell
npm run lint
npm run build
npm run deploy
```

`build` führt bei dieser statischen App die Syntaxprüfung und Regressionstests aus.
`deploy` veröffentlicht anschließend Firebase Hosting für das Projekt
`din-brief-studio`.

## Online-Version

```text
https://din-brief-studio.web.app
```

Firebase Hosting ist in `firebase.json` auf den Ordner `public/` begrenzt.

## Funktionen

- Ruhiges, responsives 2026-Interface für Desktop, Tablet und Smartphone
- Einheitliches Bedienkonzept für Anmeldung, Editor, Vorschau, Prüfung und Dialoge
- Startauswahl direkt nach der Anmeldung: geführter Brief-Assistent, vorhandenen Entwurf fortsetzen oder leer beginnen
- Sechsstufiger Assistent für Anliegen, Absender, Empfänger, Bezugsdaten, Inhalt und Abschluss
- Übergabe des Assistenten-Entwurfs an die normale Bearbeitungsmaske
- Dokumentzentrierter 3-Schritt-Workflow für die weitere Bearbeitung
- Große A4-Livevorschau als Arbeitsmittelpunkt
- DIN-Form A/B mit Faltmarken und separater Lochmarke
- Geometrische Prüfung von Absenderzeile und Anschriftfeld
- Unicode-fähiger PDF-Export mit eingebetteten lokalen Schriften und echtem Mehrseitenumbruch
- DOCX-Export mit dynamisch eingepasster Anschrift sowie optionalen Falt- und Lochmarken
- Brief als `.dinbrief.json` speichern und laden
- Absenderprofile und Empfänger-Adressbuch im Dialog
- Referenzfelder für Kunden-, Vertrags- und Zeichenangaben
- Anlagenzeilen
- Textbausteine im Schreibdialog
- Live-Prüfung für Pflichtangaben, ungültige Daten, offene Platzhalter, Anschriftfeld und Seitenzahl
- Kontogetrennte Speicherung im Browser
- Offlinefähige App-Oberfläche nach dem ersten erfolgreichen Online-Aufruf
- Sofortige Aktualisierung von Oberfläche und Skripten bei einer neuen App-Version

## Speicherung und Datenschutz

Briefe, Profile, Empfänger und eigene Textbausteine werden ausschließlich im
Browser gespeichert. Die Schlüssel sind an die Firebase-Benutzer-ID gebunden,
damit zwei Konten am selben Browser nicht dieselben Briefdaten sehen. Beim
ersten Start der neuen Version werden vorhandene, bisher ungetrennte lokale
Daten einmalig dem zuerst angemeldeten Konto zugeordnet und die alten globalen
Schlüssel entfernt.

Die Firebase-Konfiguration im Browser enthält erwartungsgemäß einen öffentlichen
Web-API-Schlüssel. Er ist kein Servergeheimnis. Für das Projekt sollten in der
Google Cloud Console passende API-Beschränkungen und ausschließlich benötigte
Firebase-Dienste aktiviert bleiben.

Die App-Oberfläche und lokale PDF-/DOCX-Erstellung funktionieren nach dem ersten
vollständigen Laden auch offline. Anmeldung, Registrierung und erneute
Authentifizierung benötigen weiterhin eine Internetverbindung.

## Drucken

In der App `Brief als PDF herunterladen` wählen. Die App erzeugt direkt eine A4-PDF-Datei,
ohne den Browser-Druckdialog zu benutzen.

Für Papierausdrucke `Drucken` wählen. Im Druckdialog:

- Papierformat: A4
- Skalierung: 100 %
- Ränder: keine oder Standard, je nach Drucker
- Hintergrundgrafiken: aus

Die App nutzt Form B als Standard:

- DIN-lang-Umschlag: 220 x 110 mm
- typisches Sichtfenster: 90 x 45 mm
- Anschriftfeld im Brief: 85 x 45 mm
- Fensterbereich: 85 x 45 mm, 20 mm von links, 45 mm von oben
- Empfängeranschrift: 25 mm von links, 62,7 mm von oben
- Absenderzeile: einzeilig, 8 pt, direkt über dem Empfänger
- Falzmarken: 105 mm und 210 mm
- Lochmarke: 148,5 mm
