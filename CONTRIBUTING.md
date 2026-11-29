# Mithelfen

DIN-Brief Studio ist eine Windows-App für private Briefe. Die lokale Nutzung ohne Konto, klare deutsche Begriffe und gute Lesbarkeit sollen erhalten bleiben. Die Gestaltung verwendet Tintenblau `#1f3a6b`, Ocker `#c8893a`, warmes Papierweiß und Fraunces für Überschriften. Ein separates Adressbuch ist nicht vorgesehen.

Du brauchst Node.js 24 mit npm, Git und für die App Windows 11 x64. Microsoft Edge wird für interne Bedienungsprüfungen und Screenshots verwendet. Die Browser-Vorschau (`npm run serve`) dient ausschließlich diesen internen Prüfungen.

Die App arbeitet dauerhaft ohne Anmeldung und Online-Abgleich. Die Netzsperre der Briefoberfläche und die lokale Speicherung müssen erhalten bleiben. Historische Konto-/Abgleich-Module und Firebase-Dateien bleiben als Quellcode-Bestand erhalten und sind nicht Teil des Installers. Firebase-Regeln dürfen für den lokalen Betrieb nicht gelockert werden.

## Fehler und Vorschläge

Bitte die [Issue-Vorlagen](https://github.com/YvesBerlin1990/DIN-Brief-Studio/issues/new/choose) verwenden. Für einen Fehler helfen Programmversion, Windows-Version und die Schritte bis zum Problem. Screenshots vorher von echten Namen, Anschriften, Briefinhalten und Kontodaten bereinigen.

## Änderungen

1. Den aktuellen Stand laden und die [Entwicklungsanleitung](docs/entwicklung.md) lesen.
2. Eine klar abgegrenzte Änderung umsetzen.
3. `npm run build` ausführen: Syntax und alle 143 Fachprüfungen müssen lokal bestehen. Bei Änderungen an `public/` oder `desktop/` zusätzlich `npm run test:windows` vollständig ausführen.
4. Bei sichtbaren Änderungen die vier Dokumentationsbilder mit `npm run docs:screenshots` erneuern und selbst ansehen. Verwende ausschließlich fiktive Briefdaten und beende den Testserver danach.
5. Im Pull Request kurz Problem, Ergebnis und tatsächlich ausgeführte Prüfungen beschreiben.

GitHub Actions ist derzeit nur manuell auslösbar. Prüfe lokal und starte keine Actions-Läufe für diese Arbeiten. Verwende für öffentliche Commits deine GitHub-noreply-Adresse, wenn deine persönliche E-Mail-Adresse geschützt ist.

Generierte Testprofile, echte Briefe, Anmeldedaten, Zugangsschlüssel und Installer gehören nicht in den Quellcode. Prüfe vor dem Entfernen einer Datei mit `git grep`, ob sie noch verwendet wird. Entferne abgeschlossene Inhalte von `tmp/` und `release/` nach der Prüfung. Wie Installer geprüft und veröffentlicht werden, steht unter [Neue Version veröffentlichen](docs/veroeffentlichen.md).
