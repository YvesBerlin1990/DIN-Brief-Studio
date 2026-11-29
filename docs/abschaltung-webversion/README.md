# Frühere Webversion vom Netz nehmen

DIN-Brief Studio gibt es nur noch als Windows-Programm. Die frühere Webversion läuft noch über Firebase Hosting (Projekt `din-brief-studio`, z. B. `din-brief-studio.web.app`). Sie hat in den Browsern ihrer Nutzer einen Service Worker mit Zwischenspeicher hinterlegt. Würde die Seite sofort gelöscht, könnte ein Browser die alte App weiter aus diesem Speicher anzeigen. Deshalb geht die Abschaltung in zwei Schritten.

## Was dieser Ordner enthält

- `public/index.html`: Hinweisseite „Die Webversion wurde eingestellt“. Jede alte Adresse zeigt nur noch diese Seite.
- `public/service-worker.js`: ersetzt beim nächsten Besuch den alten Worker, löscht dessen Zwischenspeicher (`din-brief-studio-*`), meldet sich ab und lädt das Fenster neu. Briefe im Browser-Speicher (localStorage/IndexedDB) werden nicht gelöscht.
- `firebase.json`: eigene Hosting-Konfiguration nur für diese Abschaltseite, ohne Zwischenspeicherung und mit `noindex` für Suchmaschinen.
- `abschalten.ps1`: führt beide Schritte aus.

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

Firestore, Storage und die Anmeldung im Firebase-Projekt bleiben unberührt. Sie gehören zum (derzeit ausgeblendeten) optionalen Konto der Windows-App.
