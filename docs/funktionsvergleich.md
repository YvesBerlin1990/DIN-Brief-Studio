# Aktueller Funktionsstand

Version 0.10.2 · 9. November 2026

Die Windows-App dient privaten Briefen einschließlich Schreiben an Ämter und Gerichte. Sie ist lokal ohne Konto nutzbar; das optionale Konto mit Synchronisierung ist vorübergehend ausgeblendet. Die Windows-App ist die einzige Ausgabe; die Browser-Vorschau dient nur noch intern den automatischen Prüfungen. Ein separates Adressbuch ist nicht vorgesehen.

„Meine Briefe“ nutzt breite Fenster, zeigt größere Einträge und einen lesbaren Briefauszug. Briefvorlagen, eigene Textbausteine und Briefköpfe sind getrennt. Vorhandene Kunden-, Vertrags- und Aktenzeichen lassen sich gezielt in Vorlagen einsetzen.

## Übernommene Funktionen

| Bereich | Ergebnis |
| --- | --- |
| Leeren Brief beginnen und vorhandenen Brief fortsetzen | Vorhanden. Die App startet mit „Meine Briefe“; gespeicherte Briefe werden von dort geöffnet. |
| Sechsstufiger Brief-Assistent | Auswahl, Pflichtangaben, Bezüge, Frist, Anlagen, Zusammenfassung und Übergabe an die Bearbeitung geprüft. |
| Anschriften, Schreiben und Fertigstellen | Alle drei Bereiche erreichbar. |
| Direkt auf dem Brief bearbeiten | Änderungen an Anschrift, Betreff, Brieftext und Name am Briefende werden in die Eingabefelder übernommen. |
| 30 private Briefvorlagen | Alltag, Verträge, Wohnen, Behörden und laufende Gerichtsverfahren. |
| Passende Textvorschläge | Einfügen am Ende des vorhandenen Textes geprüft. |
| Eigene Textbausteine | Anlegen, Ändern, Einfügen, Löschen und Abbrechen einer Löschung geprüft. |
| Gespeicherte Absender | In früheren Versionen geprüft; die Verwaltung ist ab 0.7.0 auf Nutzerwunsch aus der Oberfläche entfernt. Bestehende Daten bleiben in Sicherungen. |
| Gespeicherte Empfänger | In früheren Versionen geprüft; die Verwaltung ist ab 0.7.0 auf Nutzerwunsch aus der Oberfläche entfernt. Anschriften im jeweiligen Brief bleiben erhalten. |
| Datum, Ort, Kunden- und Vertragsnummern, Aktenzeichen, Anlagen | Speicherung und Verwerfen von Änderungen sowie Darstellung im Brief geprüft. |
| Form A und Form B | Umschalten geprüft. |
| Faltmarken und Lochmarke | Unabhängig schaltbar, jetzt auch in kleineren Fenstern erreichbar. |
| Fünf einstellbare Textabstände | Schaltflächen, Tastatur, Standardwerte und automatische Verteilung geprüft. |
| Verstellbare Arbeitsleiste | Maus, Pfeiltasten und Zurücksetzen per Doppelklick geprüft. |
| Briefprüfung | Fehlende Empfängeradresse und überlange Anschrift verhindern die Dateiausgabe. Die bisherigen Prüfungen für Datum, Platzhalter, Einpassung und Seitenzahl sind weiterhin enthalten. |
| PDF | Einzelne und mehrseitige Briefe mit Sonderzeichen erstellt. Seitenzahl und Briefdaten mit der ursprünglichen Ausgabe verglichen. |
| Word-Datei | Datei über die Oberfläche erstellt. Die vorhandenen Prüfungen für Dokumentaufbau, Briefmaße und Druckmarken bleiben erhalten. |
| Bearbeitbare Briefdatei | Alte Dateien mit sämtlichen Feldern geladen und wieder gespeichert. Ungültige und zu große Dateien verändern den geöffneten Brief nicht. |
| Brieftext kopieren | Vollständiger Text einschließlich Bezügen und Anlagen geprüft. |
| E-Mail und WhatsApp | Übergabe der erzeugten Links an Windows geprüft. |
| Separate Briefvorschau und Drucken | Browser-Vorschau sowie PDF-Vorschau und Druckaufruf der Windows-App geprüft. |
| Automatisches Speichern | Weiterbearbeiten nach Neuladen und nach Neustart der Windows-App geprüft. |
| Vorhandene Browserdaten | Daten eines bereits angemeldeten Browserprofils werden weiterverwendet. Alte, noch nicht einem Konto zugeordnete Daten werden in den lokalen Arbeitsbereich übernommen. Andere Konten werden dabei nicht zusammengeführt. |
| Nutzung ohne Internet | PDF und Word in der Test-Vorschau auch offline erstellt. Die Windows-App verwendet mitgelieferte Dateien und benötigt zum Schreiben kein Internet. |


## Briefaufbau und Prüfungen

Form A und B, Anschriften, Druckmarken und A4-Ausgabe sind geprüft. Vorschau und PDF verwenden dieselbe Seitenberechnung; der Abschluss bleibt mit dem letzten Textabschnitt zusammen. Kopierter PDF-Text wird für beide Briefschriften geprüft.

Der dokumentierte Stand umfasst 116 Fachprüfungen, 215 Ansichten zur Lesbarkeit und Bedienungsprüfungen in Browser und Windows. Der Bericht mit Quellen und fiktiven Beispielbriefen liegt im Projektordner unter Unterlagen/Briefpruefung/. Die öffentlich dokumentierten DIN-Grundmaße wurden geprüft; der vollständige Normtext und ein physischer Probedruck wurden nicht geprüft. Word berechnet seine eigenen Seitenumbrüche.

## Weitere Arbeiten

Automatische Updates, eine digitale Signatur des Installers und der Ausdruck auf einem frisch eingerichteten PC sind noch offen. Der ruhige Stil mit kühlem Grau und blauen Akzenten sowie die gute Lesbarkeit bleiben die Gestaltungsgrundlage.
