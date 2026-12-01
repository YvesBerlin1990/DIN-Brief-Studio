# Abschaltung der früheren Online-Dienste

Diese Unterlagen dokumentieren die Abschaltung der früheren Webversion und des früheren Online-Kontos. Für die aktuelle Windows-App gilt die [README](../../README.md).

Die frühere Webversion wurde über Firebase Hosting bereitgestellt (Projekt `din-brief-studio`, z. B. `din-brief-studio.web.app`). Ihr Service Worker konnte die alte App im Browser zwischenspeichern. Der hier dokumentierte Ablauf räumt deshalb zunächst diesen Speicher auf und schaltet erst danach die frühere Bereitstellung ab.

## Was dieser Ordner enthält

- `public/index.html`: Hinweisseite „Die Webversion wurde eingestellt“. Jede alte Adresse zeigt nur noch diese Seite.
- `public/service-worker.js`: ersetzt beim nächsten Besuch den alten Worker, löscht dessen Zwischenspeicher (`din-brief-studio-*`), meldet sich ab und lädt das Fenster neu. Briefe im Browser-Speicher (localStorage/IndexedDB) werden nicht gelöscht.
- `firebase.json`: eigene Konfiguration nur für diese Abschaltung: Hosting der Abschaltseite ohne Zwischenspeicherung und mit `noindex` sowie gesperrte Regeln für Firestore und Storage.
- `firestore.rules`, `storage.rules`: Regeln, die jeden Zugriff ablehnen.
- `abschalten.ps1`: führt die Schritte aus und bricht ab, sobald die Firebase CLI einen Fehler meldet.

## Ablauf (Windows, PowerShell, in diesem Ordner)

Voraussetzung: Node.js und einmalig `npm install -g firebase-tools`. Du meldest dich mit dem Google-Konto an, dem das Firebase-Projekt gehört.

1. **Sofort:** Die Webseite wird durch die Abschaltseite ersetzt. Die App ist damit nicht mehr nutzbar.

   ```powershell
   .\abschalten.ps1
   ```

2. **Nach etwa 2–4 Wochen:** Bis dahin haben die meisten früheren Nutzer die Seite noch einmal besucht und ihr Zwischenspeicher ist geleert. Danach wird das Hosting vollständig deaktiviert.

   ```powershell
   .\abschalten.ps1 -Endgueltig
   ```

## Online-Konto sperren

Die Windows-App hat kein Online-Konto mehr. Briefe früherer Konten übernimmt sie beim Start in die lokale Ablage. Damit der frühere Online-Speicher nicht weiter genutzt werden kann:

```powershell
.\abschalten.ps1 -OnlineSpeicherSperren
```

Das spielt Regeln ein, die jeden Lese- und Schreibzugriff auf Firestore und Storage ablehnen. Vorhandene Online-Daten werden dabei nicht gelöscht. Deaktiviere anschließend in der Firebase-Konsole unter **Authentication → Sign-in method** die Anmeldung mit E-Mail und Passwort, damit keine neuen Konten entstehen.
