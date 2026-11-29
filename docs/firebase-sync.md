# Historische Firebase-Dateien

Ab Version **0.12.0** arbeitet DIN-Brief Studio dauerhaft lokal und ohne Anmeldung. Firebase wird weder für das Schreiben noch für das Speichern, Öffnen oder Exportieren von Briefen benötigt. Es gibt keinen Schalter zum Aktivieren eines Online-Abgleichs.

## Erhaltener Quellcode-Bestand

Die früheren Module `public/auth-*.js`, `public/cloud-*.js`, `public/account-ui.js`, `public/sync-manager.js`, `public/sync-data.js`, `public/account-sync.css` und `desktop/secure-session.cjs` bleiben zur Nachvollziehbarkeit im Repository. Sie werden nicht mit dem Windows-Installer ausgeliefert. Die Briefoberfläche importiert und verwendet sie nicht.

Auch `tools/checks/account-*.cjs`, `tools/checks/sync-smoke.cjs` und `tools/checks/cloud-integration.mjs` bleiben historische Prüfprogramme. Sie beziehen sich auf die frühere Kontoversion und sind keine Prüfabläufe für die aktuelle lokale App. Die isolierten Fachprüfungen der alten Module verwenden ausschließlich Testdaten und simulierte Dienste.

## Firebase-Projekt und Regeln

Die vorhandenen Dateien `.firebaserc`, `firebase.json`, `firebase.emulators.json`, `firestore.rules`, `firestore.indexes.json` und `storage.rules` bleiben unverändert. Die Umstellung veröffentlicht keine Regeln, ändert keine Anmeldungseinstellungen und löscht keine Online-Daten.

Firebase Authentication stellt Online-Anmeldungen bereit; Firestore- und Storage-Regeln regeln den Zugriff auf dort gespeicherte Daten. Eine vollständig lokale App braucht beides nicht. Die Regeln zu lockern würde keinen lokalen Betrieb herstellen. [Firebase-Dokumentation](https://firebase.google.com/docs/rules).

## Bereits vorhandene Daten

Frühere Konto-Ablagen auf demselben PC werden in die lokale Ablage kopiert. Anlagen und Metadaten werden mitgenommen; die Originale bleiben erhalten. Alte gespeicherte Anmeldungen werden nicht geladen oder erneuert. Ausschließlich online gespeicherte Daten werden nicht heruntergeladen und bleiben vom Umbau unberührt.

Siehe [lokal speichern und sichern](lokal-speichern.md) und [Entwicklung](entwicklung.md).
