# Frühere Webversion abschalten

DIN-Brief Studio gibt es nur noch als Windows-Programm. Die frühere Webversion lief über Firebase Hosting und hat in den Browsern ihrer Nutzer einen Service Worker mit Zwischenspeicher hinterlegt. Ohne weiteren Schritt kann ein Browser deshalb noch eine alte Fassung aus diesem Speicher anzeigen.

`service-worker.js` in diesem Ordner räumt das auf: Er löscht alle Zwischenspeicher, deren Name mit `din-brief-studio-` beginnt, meldet sich selbst ab und lädt offene Fenster neu. Er wird von der App nirgends registriert, sondern ersetzt nur den alten Worker unter derselben Adresse.

## Einmalig veröffentlichen

Ob und wann das geschieht, entscheidet der Betreiber. Das Repository enthält dafür keine Hosting-Konfiguration mehr.

1. Einen leeren Ordner anlegen, zum Beispiel `abschaltung/`.
2. Diese `service-worker.js` hineinkopieren und eine kurze `index.html` mit dem Hinweis auf das Windows-Programm ergänzen.
3. Eine eigene, temporäre `firebase.json` mit `"hosting": {"public": "abschaltung"}` verwenden und für `/service-worker.js` den Header `Cache-Control: no-cache, max-age=0` setzen.
4. `firebase deploy --only hosting --project din-brief-studio` ausführen.

Der Browser lädt den neuen Worker beim nächsten Besuch der alten Adresse. Danach kann die Hosting-Seite nach einigen Wochen deaktiviert werden (`firebase hosting:disable`).
