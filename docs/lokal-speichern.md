# Dauerhaft lokal arbeiten

Ab Version **0.12.0** benötigt DIN-Brief Studio weder Anmeldung noch Konto oder Firebase. Die App öffnet direkt deine Briefübersicht. Briefe, Anlagen, Vorlagen, Ablageangaben und Wörterbuch bleiben auf deinem PC.

## Während der Arbeit

Die App speichert Änderungen automatisch in ihrer lokalen SQLite-Ablage unter `%APPDATA%\DIN-Brief Studio`. Nach dem Schließen und erneuten Starten arbeitest du dort weiter. Die Ablage bleibt bei einer Deinstallation erhalten.

## Eine Datei an einem eigenen Ort speichern

- **Datei → Briefdatei speichern …** oder **Strg + S**: eine bearbeitbare `.dinbrief`-Datei mit aktuellem Brief, Anlagen und Bildern an einem selbst gewählten Ort speichern.
- **Datei → Briefdatei oder Sicherung öffnen …**: eine gespeicherte Datei wieder einlesen. Doppelklick und Drag & Drop funktionieren ebenfalls.
- **Meine Briefe → Datensicherung und Dateien → Alle Daten sichern**: die gesamte Ablage einschließlich früherer Fassungen, Papierkorb, Textbausteinen, Briefköpfen und eigenem Wörterbuch sichern.
- **Fertigstellen → PDF oder Word**: einen fertigen Brief ausgeben.

Änderungen werden weiterhin automatisch in der App-Ablage gespeichert. Eine zuvor exportierte `.dinbrief`-Datei wird erst beim erneuten Speichern über den Dateidialog aktualisiert. Wähle dafür dieselbe Datei und bestätige das Ersetzen. Für einen anderen PC nimmst du die Briefdatei oder eine vollständige Sicherung mit.

Zusätzlich legt die App tägliche lokale Sicherungen an und behält sieben Sicherungstage. Für einen Defekt oder Verlust des PCs hilft eine selbst aufbewahrte Sicherung auf einem zweiten Datenträger.

## Frühere Konto-Ablagen

Bereits auf diesem PC gespeicherte frühere Konto-Ablagen werden einmalig in die lokale Ablage kopiert, einschließlich Anlagen, Vorlagen und eigenem Wörterbuch. Die Originale bleiben erhalten. Bei beschädigten Daten oder fehlenden Anlagen zeigt die App einen Hinweis; sie markiert eine fehlgeschlagene Übernahme nicht als abgeschlossen.

Es erfolgt keine Anmeldung und kein Download früherer Online-Kopien. Daten, die ausschließlich im bisherigen Firebase-Konto liegen, sind dadurch nicht automatisch auf dem PC vorhanden. Die Umstellung löscht keine Daten im Firebase-Projekt.

## Internet und Updates

Die Briefoberfläche darf keine Netzwerkverbindungen öffnen. Anmeldung, Firebase-Konfiguration, Cloud-Transport und Online-Abgleich werden nicht mit der Windows-App ausgeliefert. Frühere gespeicherte Anmeldungen werden weder geladen noch erneuert.

Programmupdates über GitHub verwenden eine getrennte Sitzung und bleiben möglich. Dafür werden keine Briefinhalte oder Kontodaten benötigt. Ohne Internet kannst du weiter schreiben, speichern, drucken und exportieren.

Wenn du ausdrücklich **E-Mail**, **WhatsApp** oder eine externe Informationsquelle öffnest, startet das zugehörige externe Programm beziehungsweise der Browser. Solche selbst gewählten Übergaben sind von der lokalen Ablage getrennt.

Details zur [Benutzeranleitung](anleitung.md), zur [Entwicklung](entwicklung.md) und zu den [historischen Firebase-Dateien](firebase-sync.md).
