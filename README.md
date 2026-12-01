<p align="center"><img src="src/renderer/icons/app-icon-192.png" width="80" height="80" alt="Logo von DIN-Brief Studio: Briefbogen mit Falzmarke" /></p>

<h1 align="center">DIN-Brief Studio</h1>

<p align="center">Schreib deine Briefe, behalte den Überblick und gib sie als PDF oder Word-Datei aus.<br />Für Windows 11 x64. Lokal und ohne Konto.</p>

<p align="center">
  <img src="docs/badges/version.svg" alt="Version 0.11.0" />
  <img src="docs/badges/windows.svg" alt="Windows 11 · x64" />
  <img src="docs/badges/lokal.svg" alt="Lokal · ohne Konto" />
  <img src="docs/badges/updates.svg" alt="Automatische Updates" />
  <img src="docs/badges/pruefungen.svg" alt="Prüfungen: Fachprüfungen lokal" />
</p>

<p align="center"><a href="https://github.com/YvesBerlin1990/DIN-Brief-Studio/releases/latest"><strong>Windows-Version herunterladen</strong></a> · <a href="docs/anleitung.md">Anleitung</a> · <a href="docs/veroeffentlichen.md">Neue Version veröffentlichen</a> · <a href="docs/entwicklung.md">Entwicklung</a></p>

DIN-Brief Studio ist eine Desktop-App für private Briefe nach DIN 5008. Du schreibst direkt auf dem Brief, verwaltest deine Entwürfe auf dem PC und speicherst fertige Schreiben als PDF oder bearbeitbare Word-Datei. Zum Schreiben, Verwalten und Exportieren brauchst du keine Internetverbindung.

## Was die App kann

| Dein Anliegen | Das hilft dir dabei |
| --- | --- |
| Einen Brief beginnen | Leerer Brief, 30 Briefvorlagen oder eine Schreibhilfe für dein Anliegen. |
| Anschriften eingeben | Eingabehilfe für Deutschland, Postfach und Ausland; Kunden-, Vertrags- und Aktenzeichen. |
| Direkt schreiben | Text auf dem Brief bearbeiten, Schrift und Größe wählen, fett, kursiv und Listen verwenden. |
| Rechtschreibung prüfen | Deutsches Offline-Wörterbuch mit Vorschlägen und eigenen Wörtern. |
| Wiederkehrendes verwenden | Eigene Textbausteine und Briefköpfe mit Logo, Fußzeile und Bildunterschrift. |
| Anlagen ergänzen | Anlagenliste sowie PDF- und Bilddateien für die gemeinsame PDF-Ausgabe. |
| Briefe wiederfinden | Suche, Gruppen, Bearbeitungsstand, Erinnerungen und lesbarer Briefauszug. |
| Etwas zurückholen | Frühere Fassungen, Papierkorb und Wiederherstellung aus Sicherungen. |
| Einen Brief mitnehmen | PDF, bearbeitbare Word-Datei oder eine `.dinbrief`-Datei; Öffnen per Doppelklick und Drag & Drop. |
| Aktuell bleiben | Updates im Hintergrund laden und beim Beenden installieren. |

![Meine Briefe in Tintenblau: Briefübersicht mit Suche, Ablage und Briefauszug anhand fiktiver Daten](docs/screenshots/meine-briefe.png)

## Installieren

Unter „Veröffentlichungen“ findest du immer die neueste freigegebene Version. Die Quellcode-Version steht im Badge oben; sie kann neuer sein als die zuletzt veröffentlichte.

1. Öffne die [Windows-Veröffentlichungen](https://github.com/YvesBerlin1990/DIN-Brief-Studio/releases/latest).
2. Lade den dort angebotenen Windows-x64-Installer herunter und starte ihn.
3. Wähle den Installationsort und öffne DIN-Brief Studio anschließend über das Startmenü.

Der Installer ist noch nicht digital signiert. Windows SmartScreen kann deshalb eine Warnung anzeigen. Bei deinem bewusst heruntergeladenen Installer führen **Weitere Informationen → Trotzdem ausführen** weiter.

Die App sucht beim Start und danach alle sechs Stunden nach Updates. Neue Versionen lädt sie im Hintergrund und installiert sie beim Beenden. Unter **Hilfe → Nach Updates suchen** kannst du selbst prüfen. Ohne Internet kannst du weiter schreiben und lokal speichern.

**Einmaliger Umstieg:** Versionen bis 0.10.2 können sich noch nicht selbst aktualisieren. Installiere die erste Version ab 0.11.0 einmal von Hand; danach steht die automatische Update-Funktion bereit.

## Briefe schreiben in drei Schritten

1. **Briefangaben:** Trage Empfänger und Absender ein. Ergänze bei Bedarf Datum, Bezugsnummern und Anlagenliste.
2. **Schreiben:** Bearbeite den Text direkt auf dem Brief. Mit **Seitenleiste einblenden** erreichst du Anlagen, Briefkopf, Unterschrift und Abstände.
3. **Fertigstellen:** Gehe die Briefprüfung durch und speichere als PDF, Word-Datei oder `.dinbrief`. Hier findest du auch Vorschau, Drucken und Druckeinstellungen.

![Schritt Schreiben mit formatiertem Brief und Werkzeugleiste in der neuen Tintenblau-Gestaltung](docs/screenshots/schreiben.png)

![Schritt Fertigstellen mit bereitem fiktivem Brief, Briefprüfung und Ausgabeoptionen](docs/screenshots/fertigstellen.png)

Deine Änderungen werden automatisch lokal gespeichert. Über **Meine Briefe** kommst du zur Übersicht zurück. Der kleine Pfeil neben **Neuer Brief** bietet **Leerer Brief**, **Aus Vorlage** und **Mit Schreibhilfe** an.

## Vorlagen

Du findest 30 Briefvorlagen für private Anliegen – etwa Wohnen, Verträge, Bewerbungen, Behörden und laufende Gerichtsverfahren. Zuerst siehst du eine Vorschau. Du kannst daraus einen neuen Brief beginnen oder nach Bestätigung den Text eines geöffneten Briefs ersetzen. Der vorherige Stand bleibt als frühere Fassung erhalten.

**Textbausteine** und **Eigene Briefköpfe** haben getrennte Bereiche. Angaben in eckigen Klammern füllst du selbst aus; passende vorhandene Bezugsnummern kannst du gezielt übernehmen. Beachte die jeweiligen Hinweise und Quellen zur Vorlage.

![Vorlagenübersicht mit Anliegenfilter und Vorschau eines fiktiven Behördenschreibens](docs/screenshots/vorlagen.png)

## Deine Daten

Briefe und beigefügte Dateien bleiben auf deinem PC. Die App speichert deine Änderungen automatisch unter `%APPDATA%\DIN-Brief Studio`. Eine Anmeldung ist nicht erforderlich.

Mit **Alle Daten sichern** nimmst du Briefe, frühere Fassungen, Papierkorb, Anlagen und eigene Vorlagen mit. **Sicherung einlesen** fügt gesicherte Briefe als zusätzliche Kopien hinzu; Adressen, Textbausteine und Briefköpfe, die es schon genauso gibt, werden nicht doppelt übernommen. Wird eine Sicherung größer als 128 MB, bietet die App an, sie ohne PDF- und Bilddateien zu speichern.

Die Windows-App legt tägliche lokale Sicherungen an und behält sieben Sicherungstage. Eine Deinstallation entfernt den Datenordner nicht. Bewahre zusätzlich eine eigene Sicherung an einem zweiten Ort auf. Die [Anleitung](docs/anleitung.md) erklärt Speicherort und Wiederherstellung.

Für einen anderen PC verwendest du eine vollständige Sicherung oder eine bearbeitbare `.dinbrief`-Datei. Die [Anleitung](docs/anleitung.md) beschreibt beide Wege.

## Briefaufbau nach DIN 5008

Die App bietet A4 mit **210 × 297 mm**, Form A und B, Fensteranschrift sowie unabhängig schaltbare Falt- und Lochmarken. Vorschau und PDF verwenden dieselbe Seitenberechnung. Word berechnet seine Seitenumbrüche selbst.

Der Aufbau orientiert sich an öffentlich dokumentierten DIN-Grundmaßen und Postvorgaben. **Die vollständige Norm wurde nicht geprüft.** Prüfe vor dem Versand einen Probedruck mit deinem Drucker und Umschlag bei 100 Prozent beziehungsweise „Tatsächliche Größe“.

## Aus dem Quellcode starten

Du brauchst **Node.js 24 mit npm**, Git und Windows 11 x64.

```powershell
git clone https://github.com/YvesBerlin1990/DIN-Brief-Studio.git
cd DIN-Brief-Studio
npm ci
npm run build
npm run desktop
```

## Prüfen

```powershell
npm run build
npm run test:windows
```

`build` prüft die Syntax und führt alle **Fachprüfungen lokal** aus. `test:windows` erstellt die App und prüft **13 Bedienungsbereiche mit der echten Windows-.exe**. Die Update-Konfiguration wird beim Build und im fertigen Installer geprüft. GitHub Actions ist derzeit nur manuell auslösbar.

Weitere Abläufe stehen unter [Entwicklung](docs/entwicklung.md), [Neue Version veröffentlichen](docs/veroeffentlichen.md) und [Mithelfen](CONTRIBUTING.md). Die [Dokumentationsübersicht](docs/README.md) und die [Werkzeugübersicht](tools/README.md) helfen dir, die passenden Dateien zu finden.

## Lizenzen

Für das Gesamtprojekt ist noch keine eigene Open-Source-Lizenz festgelegt. Bibliotheken, Schriften, Wörterbuch und Update-Komponente sind mit ihren Hinweisen unter [Drittanbieter-Hinweise](THIRD_PARTY_NOTICES.md) aufgeführt.

<sub>Alle Namen, Anschriften und Briefinhalte in den Screenshots sind frei erfunden.</sub>
