<p align="center"><img src="public/app-icon-192.png" width="76" height="76" alt="DIN-Brief Studio" /></p>

<h1 align="center">DIN-Brief Studio</h1>

<p align="center">Private Briefe schreiben, ordentlich ablegen und als PDF ausgeben.<br />Für Windows. Lokal nutzbar, ohne Konto.</p>

<p align="center">
  <a href="https://github.com/YvesBerlin1990/DIN-Brief-Studio-Releases/releases/latest"><img src="docs/badges/version.svg" alt="Version 0.10.2" /></a>
  <img src="docs/badges/windows.svg" alt="Windows 11 x64" />
  <img src="docs/badges/lokal.svg" alt="Lokal ohne Pflichtkonto nutzbar" />
  <a href="https://github.com/YvesBerlin1990/DIN-Brief-Studio/actions/workflows/pruefen.yml"><img src="docs/badges/pruefungen.svg" alt="Prüfungen zur veröffentlichten Version bestanden" title="Geprüfter Stand der aktuellen Veröffentlichung; aktuelle Läufe per Klick ansehen" /></a>
</p>

<p align="center"><a href="https://github.com/YvesBerlin1990/DIN-Brief-Studio-Releases/releases/latest"><strong>Windows-Version herunterladen</strong></a> · <a href="docs/windows-vorschau.md">Anleitung</a> · <a href="docs/entwicklung.md">Entwicklung</a> · <a href="https://github.com/YvesBerlin1990/DIN-Brief-Studio/issues/new/choose">Fehler oder Vorschlag melden</a></p>

![Meine Briefe: helle Ablage auf kühlem Grau mit lesbarem Briefauszug](docs/screenshots/meine-briefe.png)

## Briefe für den privaten Alltag

DIN-Brief Studio hilft bei Schreiben an Vermieter, Versicherungen, Unternehmen, Ämter und Gerichte. Du beginnst mit einem leeren Brief, einer passenden Vorlage oder der Schreibhilfe. Die drei Schritte **Briefangaben**, **Schreiben** und **Fertigstellen** führen bis zur Ausgabe.

Dieses Repository enthält die **Windows-App** (.exe) und ihre Oberfläche. Sie ist die einzige Ausgabe; die frühere Webversion wird nicht mehr angeboten. Eine lokale Browser-Vorschau gibt es nur noch intern für automatische Prüfungen.

## Was die App kann

| Bereich | Möglichkeiten |
| --- | --- |
| **Meine Briefe** | Suchen, filtern, sortieren, Entwürfe wiederfinden, Erinnerungen, Papierkorb und frühere Fassungen. In breiten Fenstern mit einem lesbaren Briefauszug. |
| **Schreiben** | Direkt auf dem Brief bearbeiten, Schrift und Größe wählen, fett und kursiv schreiben sowie Aufzählungen und nummerierte Listen verwenden. |
| **Rechtschreibung** | Deutsche Prüfung auf dem PC und eigenes Wörterbuch. |
| **Vorlagen** | 30 Briefvorlagen für private Anliegen. Textbausteine und eigene Briefköpfe haben getrennte Bereiche. |
| **Wiederkehrende Angaben** | Kunden-, Vertrags- und Aktenzeichen gezielt in passende Vorlagenfelder einsetzen. |
| **Eigener Briefkopf** | Name, Kontakt, Logo, Fußzeile und eine Unterschrift als Bild verwenden. |
| **Anlagen** | Anlagen auflisten sowie PDF- und Bilddateien an die PDF-Ausgabe anhängen. |
| **A4-Ausgabe** | Form A und B, Fensteranschrift, Falt- und Lochmarken sowie eine mehrseitige Vorschau mit derselben Seitenberechnung wie die PDF. |
| **Speichern und Ausgeben** | Automatisch lokal speichern, PDF, bearbeitbare Word-Datei, Briefdatei und vollständige Datensicherung erstellen. |

## Installieren

1. Die [aktuelle Windows-Veröffentlichung](https://github.com/YvesBerlin1990/DIN-Brief-Studio-Releases/releases/latest) öffnen.
2. Den Installer **DIN-Brief-Studio-0.10.2-Windows-x64-Setup.exe** herunterladen und starten.
3. DIN-Brief Studio über das Startmenü öffnen und einen Brief beginnen.

Die Ausgabe ist für **Windows 11 mit 64-Bit-Prozessor** vorbereitet. Node.js oder andere Entwicklungsprogramme brauchst du zur normalen Nutzung nicht. Schreiben, Rechtschreibprüfung und lokale Ausgabe funktionieren ohne Internetverbindung.

Neue Versionen lädt die App automatisch im Hintergrund und installiert sie beim Beenden; unter „Hilfe“ lässt sich auch gezielt nach Updates suchen. Installer und Updates liegen im öffentlichen Release-Repository, der Quellcode bleibt privat. Der Installer ist noch nicht digital signiert, Windows kann deshalb beim ersten Start eine SmartScreen-Warnung zeigen. Die App selbst verlangt kein Konto.

## Ruhig schreiben, den Brief im Blick behalten

Die Bearbeitung findet auf einer gemeinsamen Schreibfläche statt. Schrift, Formatierung, Rechtschreibprüfung und Ansicht bleiben erreichbar. Zusätzliche Briefangaben lassen sich bei Bedarf öffnen.

![Schreibbereich mit Briefvorschau und klarer Werkzeugleiste](docs/screenshots/schreiben.png)

## Vorlagen übersichtlich auswählen

**Briefvorlagen**, **Textbausteine** und **eigene Briefköpfe** sind voneinander getrennt. Vor dem Verwenden siehst du eine Vorschau. Der Text eines geöffneten Briefs wird erst nach einer Bestätigung ersetzt; der vorherige Stand bleibt als frühere Fassung erhalten.

![Vorlagen für den privaten Gebrauch mit einer Vorschau](docs/screenshots/vorlagen.png)

Die Gerichtsvorlagen sind für Begleit- und Mitteilungsschreiben in bestehenden Verfahren gedacht. Hinweise auf besondere Formulare und Einreichungswege stehen bei den passenden Vorlagen.

## Deine Daten

Briefe werden auf dem eigenen PC gespeichert. Für das Schreiben und lokale Speichern ist keine Anmeldung erforderlich. Eine vollständige Sicherungsdatei hilft beim Umzug auf einen anderen PC.

Das optionale Konto mit Abgleich zwischen PCs ist vorübergehend ausgeblendet. Die App arbeitet ausschließlich mit der lokalen Ablage und baut dafür keine Verbindung zu Firebase auf. [Technischer Stand](docs/firebase-sync.md).

## Briefaufbau und Prüfungen

A4-Seiten haben **210 × 297 mm**. Die angebotenen Briefformen orientieren sich an den öffentlich dokumentierten Grundmaßen von DIN 5008 und den Anschriftvorgaben der Deutschen Post. Vorschau, lange Anschriften, beide Schriftfamilien und das Kopieren von PDF-Text werden geprüft. Grußformel und Name bleiben beim letzten Textabschnitt.

Die vollständige kostenpflichtige Norm wurde nicht geprüft. Ein Probedruck mit dem eigenen Drucker und Umschlag bleibt sinnvoll. Word berechnet seine Seitenumbrüche selbst.

Bei jeder Änderung am Code läuft auf GitHub eine kurze Linux-Prüfung (Build, Fachprüfungen und bekannte Sicherheitsmeldungen der Abhängigkeiten), die im kostenlosen Kontingent bleibt. Die Prüfung mit der echten Windows-App läuft auf dem eigenen PC mit `npm run test:windows` oder bei Bedarf manuell auf GitHub. Die aktuelle Testbasis umfasst **133 Fachprüfungen**, ergänzt durch Bedienungsprüfungen und eine Lesbarkeitsprüfung mit 215 Ansichten. Linux ist eine Prüfplattform für den Quellcode; eine Linux-Desktop-Ausgabe wird nicht angeboten.

## Aus dem Quellcode starten

Voraussetzungen: **Node.js 24**, npm, Git und **Python 3** für die Fachprüfungen. Für die Desktop-App wird Windows 11 x64 benötigt.

```powershell
git clone https://github.com/YvesBerlin1990/DIN-Brief-Studio.git
cd DIN-Brief-Studio
npm ci
npm run build
npm run desktop
```

Mit `npm run desktop:dist` entsteht der Windows-Installer unter `release/`. `npm run serve` startet unter http://127.0.0.1:4173 eine Test-Vorschau. Sie dient intern ausschließlich den automatischen Prüfungen und ist kein Produkt; eine Webversion wird nicht mehr angeboten.

[Entwicklung und Prüfabläufe](docs/entwicklung.md) · [Funktionsstand](docs/funktionsvergleich.md) · [Mithelfen](CONTRIBUTING.md)

## Lizenzen

Für das Gesamtprojekt ist derzeit keine eigene Open-Source-Lizenz festgelegt. Die Hinweise und Lizenztexte der verwendeten Bibliotheken, Schriften und des Wörterbuchs sind unter [Drittanbieter-Hinweise](THIRD_PARTY_NOTICES.md) verlinkt.

<sub>Alle Namen, Anschriften und Briefinhalte in den Screenshots sind erfunden.</sub>
