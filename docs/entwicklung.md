# Entwicklung und Prüfabläufe

Das Repository enthält die Oberfläche und die Windows-Anwendung. Die Windows-App (.exe) ist die einzige Ausgabe; eine Webversion wird nicht mehr angeboten. Die aktuelle installierbare Ausgabe liegt unter [GitHub Releases](https://github.com/YvesBerlin1990/DIN-Brief-Studio/releases/latest).

## Voraussetzungen

- Node.js 24 mit npm.
- Windows 11 x64 für Desktop-App und Installer.
- Git zum Laden des Repositorys.
- Python 3 für die Fachprüfungen; es werden nur Module der Standardbibliothek benötigt.
- Microsoft Edge für die lokalen Bedienungsprüfungen und Screenshots.

## Starten

```powershell
git clone https://github.com/YvesBerlin1990/DIN-Brief-Studio.git
cd DIN-Brief-Studio
npm ci
npm run build
npm run desktop
```

`npm run serve` startet unter http://127.0.0.1:4173 eine Test-Vorschau im Browser. Sie dient intern ausschließlich den automatischen Bedienungsprüfungen und ist kein Produkt. Sie registriert keinen Service Worker und ist nicht installierbar.

## Prüfen

| Befehl | Zweck |
| --- | --- |
| `npm run build` | Lokale Bibliotheken, Texteditor und Wörterbuch vorbereiten; Syntax und Fachprüfungen ausführen. |
| `npm run test:library-layout` | Neue Briefübersicht, Briefauszug, Suche, viele Briefe und mehrere Fenstergrößen prüfen. |
| `npm run test:navigation` | Öffnen, Ablegen, Fassungen, Papierkorb und Sicherungen prüfen. |
| `npm run test:templates` | Vorlagen, Textbausteine und Briefköpfe prüfen. |
| `npm run test:standards` | Briefformen, lange Anschriften und Nummernübernahme prüfen. |
| `npm run test:pagination` | Mehrseitige Vorschau und Umbruch prüfen. |
| `npm run test:pdf-copy` | PDF-Text und Schriftstile prüfen. |
| `npm run audit:ui` | Lesbarkeit in unterschiedlichen Fenstergrößen prüfen. |

Die Bedienungsprüfungen benötigen die laufende Test-Vorschau. Die zusätzlichen Varianten mit `:packaged` verwenden eine zuvor mit `npm run desktop:pack` erstellte Windows-Ausgabe. Sie arbeiten mit getrennten Testprofilen. Die echte Ablage der installierten App wird nicht verwendet.

## Windows-App prüfen (kostenlos auf dem eigenen PC)

```powershell
npm run test:windows
```

Erstellt die App unter `release/win-unpacked` und startet nacheinander alle 13 Prüfungen mit der echten `DIN-Brief Studio.exe` (Varianten `:packaged`). Am Ende steht eine Übersicht mit OK/FEHLER je Bereich. Mit `npm run test:windows -- --ohne-build` wird eine vorhandene Ausgabe wiederverwendet. Die Prüfungen arbeiten mit eigenen Testprofilen; die echte Ablage bleibt unberührt.

## Automatische Prüfungen auf GitHub

Derzeit sind die automatischen Auslöser vorübergehend abgeschaltet: Beide Workflows starten nur auf Knopfdruck unter Actions, geprüft wird lokal mit `npm run build` und `npm run test:windows`. Im Normalbetrieb läuft bei Pushes und Pull Requests nur der Workflow „Prüfungen“ auf Linux (Build, Syntax, Fachprüfungen, `npm audit`, ca. 3–4 Minuten). Der Workflow „Windows-Prüfung (manuell)“ startet nur auf Knopfdruck unter Actions. Windows-Minuten zählen bei privaten Repositories doppelt, ein Lauf verbraucht grob 40–60 Minuten. Vor dem Zusammenführen größerer Änderungen daher `npm run test:windows` lokal ausführen.

## Windows-Installer erstellen

```powershell
npm run desktop:dist
```

Die Ausgabe entsteht vorübergehend unter `release/`. Nach Prüfung nur den aktuellen Installer veröffentlichen und abgelöste Installer sowie abgeschlossene Testablagen entfernen. Es werden keine Versionsarchive geführt. Wie eine neue Version an alle Nutzer ausgeliefert wird, steht unter [Neue Version veröffentlichen](veroeffentlichen.md). Die Signierung ist noch offen.

## Screenshots erneuern

Bei laufender Test-Vorschau erstellt `npm run docs:screenshots` die drei aktuellen Bilder unter `docs/screenshots/`. Das Programm verwendet einen isolierten Browserkontext und ausschließlich fiktive Briefdaten. Die bestehenden Bilder werden ersetzt.

## Konto und Abgleich (vorübergehend ausgeblendet)

Das optionale Konto und der Abgleich sind vorübergehend ausgeblendet. Der Code bleibt im Repository; in `public/app.js` schaltet die Konstante `CLOUD_SYNC_ENABLED` beides wieder ein. Solange sie `false` ist, zeigt die App weder „Konto“ noch Abgleichstatus und startet keine Anmeldung und keinen Abgleich. [Einrichtung und Prüfungen des Abgleichs](firebase-sync.md) beschreibt Firebase, Emulatoren und Zugriffsregeln.

Firebase Hosting ist nicht mehr eingerichtet. Zum einmaligen Aufräumen der früheren Webversion in den Browsern ihrer Nutzer liegt ein Abschalt-Worker unter [abschaltung-webversion](abschaltung-webversion/README.md).

## Dateistruktur

```text
desktop/            Windows-Fenster, sichere Anmeldung und lokale Datenbank
public/             Oberfläche, Briefberechnung, PDF und Word
ui/                 Texteditor und Rechtschreibprüfung
tests/              Fachprüfungen und fiktive Beispieldaten
tools/              Erstellung, Bedienungsprüfungen und Screenshots
docs/               Anleitung, Einrichtung und aktuelle Screenshots
tmp/                Nur vorübergehende Prüfdateien (nicht in Git)
release/            Nur vorübergehende Windows-Ausgabe (nicht in Git)
```

Die lokale Desktop-Projektablage des Projektinhabers hat zusätzlich die Bereiche Programm, Entwicklung und Unterlagen. Diese übergeordnete Ablage und portable Werkzeuge sind keine Voraussetzung für einen normalen Git-Klon.

## Vorbereitete Abhängigkeiten

Nanoid 3.3.18 und Minimatch 11.0.1 sind festgelegt, um die gemeldeten Sicherheitslücken älterer Versionen zu vermeiden. Die älteren Hunspell-Bindings erwarten noch einen direkt aufrufbaren Nanoid-Import. tools/prepare-dependencies.mjs passt ausschließlich diesen Import in den festgelegten Hunspell-/Loader-Versionen an. Der Schritt läuft nach npm ci sowie vor dem Build, ist wiederholbar und meldet unerwartete Versions- oder Quelländerungen als Fehler. Die Rechtschreibprüfung wird mit dem tatsächlichen Wörterbuch geprüft.
