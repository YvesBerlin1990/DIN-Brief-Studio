# Optionales Konto und Synchronisierung

Stand: 8. November 2026, Windows-Vorschau 0.6.0.

> **Vorübergehend ausgeblendet.** Konto und Abgleich sind derzeit in der App nicht sichtbar und laufen nicht. Der Code bleibt erhalten; `CLOUD_SYNC_ENABLED` in `public/app.js` schaltet beides wieder ein. Die npm-Befehle `test:sync`, `test:sync:packaged`, `test:accounts` und `audit:accounts` sind bis dahin entfernt; die Prüfprogramme liegen weiterhin unter `tools/` und lassen sich direkt mit `node` starten. Firestore- und Storage-Regeln sowie die Emulator-Konfiguration bleiben unverändert. Firebase Hosting ist nicht mehr eingerichtet.

## Vorhandene Einrichtung

Das Projekt `din-brief-studio` verwendet Firebase Authentication für E-Mail und Passwort, Cloud Firestore Standard in `europe-west3` sowie den Firebase-Storage-Bucket `din-brief-studio.firebasestorage.app` in derselben Region. Das bestehende Abrechnungskonto wurde beibehalten. Es wurde kein Hosting-Update der Web-App veröffentlicht.

Der Windows-Client hat einen eigenen öffentlichen Firebase-API-Schlüssel mit Beschränkung auf Identity Toolkit und Secure Token. Er hat keine HTTP-Referrer-Beschränkung, da ein Windows-Programm keinen Web-Referrer besitzt. Der bisherige Web-Schlüssel wurde unverändert gelassen. API-Schlüssel erteilen keinen Zugriff auf Briefdaten; dieser wird mit echten ID-Token und den serverseitigen Regeln geprüft. Administrative Anmeldedaten sind weder im Repository noch im Installer enthalten.

Die Dateiregeln prüfen den Löschstatus eines Kontos zusätzlich in Firestore. Dafür ist dem vorhandenen Firebase-Storage-Servicekonto die Rolle `roles/firebaserules.firestoreServiceAgent` zugeordnet. Die Download-CORS-Konfiguration erlaubt den Desktop-Ursprung `studio://app`, die beiden Hosting-Domains des Projekts und die lokalen Vorschauports 4173/4178. Sie ändert keine Datenberechtigung.

## Daten und Abgleich

- Lokale SQLite- beziehungsweise Browserdaten bleiben unabhängig vom Netzwerk nutzbar. Ein Konto hat einen getrennten Namensraum; Daten eines anderen Kontos werden nicht automatisch übernommen.
- Der Benutzer aktiviert den Abgleich und wählt einzelne Briefe beziehungsweise zusätzliche Datengruppen. Neue lokale Briefe werden nicht automatisch freigegeben. Neu empfangene Kontobriefe werden in die Auswahl aufgenommen.
- Die dauerhafte Abgleichliste liegt mit den Briefdaten im lokalen Arbeitsbereich. Ausgewählte Änderungen und endgültige Löschungen werden beim nächsten Start erneut ermittelt, auch wenn das Programm zwischen Speichern und Übertragen beendet wurde.
- Firestore enthält kleine Datensätze unter `users/{uid}/items/{kind_hash}`. Sie verweisen auf komprimierte, anhand ihrer Prüfsumme identifizierte JSON-Stände unter `users/{uid}/payloads/{hash}`. Bilder und Anlagen liegen unter `users/{uid}/assets/{hash}`. Es werden keine öffentlichen Download-Links verwendet.
- Der Client akzeptiert höchstens 8 MB entpackte JSON-Daten je Eintrag und 20 MB je Anlagendatei. Prüfsummen, Dateitypen und Bild- beziehungsweise PDF-Metadaten werden vor der Übernahme geprüft. Bestehende lokale Größen- und Sicherungsgrenzen gelten weiterhin.
- Änderungen an Firestore-Köpfen verwenden `currentDocument.updateTime` beziehungsweise `exists: false`. Ein überholter Schreiber kann neuere Daten nicht überschreiben. Gleichzeitig geänderte Stände bleiben als getrennte lokale Einträge erhalten; der Benutzer entscheidet über den weiteren Abgleich.
- Vor dem Übernehmen eines empfangenen Stands wird erneut geprüft, ob inzwischen lokal weitergeschrieben wurde. Solange ein Bearbeitungsdialog offen ist, wird die Übernahme verschoben. Kontowechsel und Pausieren brechen laufende Netzwerkanfragen ab.
- Endgültige Löschungen erzeugen Löschmarkierungen. Unveränderte empfangende Briefe kommen zunächst in den lokalen Papierkorb. Gleichzeitige Bearbeitungen lösen einen Konflikt aus. Dateien und nicht mehr verknüpfte Übertragungsstände werden bei „Alle Online-Kopien entfernen“ beziehungsweise Kontolöschung entfernt; eine automatische Bereinigung verwaister Objekte ist noch nicht enthalten.
- Die Kontolöschung setzt zuerst eine unveränderliche Sperrmarkierung unter `users/{uid}/control/account`. Dadurch können noch nicht abgelaufene ID-Token anschließend keine neuen Briefdaten oder Dateien mehr anlegen. Die Markierung enthält keine E-Mail-Adresse oder Briefinhalte. Lokale Daten werden vorher in die lokale Ablage kopiert.

Die Windows-Anmeldung liegt getrennt von den Briefdaten in `anmeldung.geschuetzt`, verschlüsselt über die asynchrone Electron-`safeStorage`-Schnittstelle und Windows DPAPI. Passwörter werden nicht gespeichert. Im Browser wird bei gewünschtem Merken `sessionStorage` verwendet. Sicherungen enthalten keine Token und keine Abgleichfreigaben. Vorhandene alte UID-Zuordnungen gelten ausschließlich für lokale Daten und berechtigen nicht zum Online-Zugriff.

Die Übertragung ist TLS-geschützt; zusätzliche Ende-zu-Ende-Verschlüsselung ist nicht enthalten. Firebase Authentication ist ein eigener Kontodienst; der Standort Frankfurt bezieht sich auf Briefdaten und Dateien. Für Dateien ist eine Wiederherstellungsfrist beim Speicheranbieter von sieben Tagen aktiviert. Vor einer breiten öffentlichen Freigabe sind projektweite Kostenalarme, zusätzliche Nutzerquoten und die endgültige Aufbewahrungsregelung festzulegen.

## Wiederholbare Prüfungen

Für die ausschließlich lokale Testumgebung Java 21 und Node.js 24 verwenden. Sie verwendet das Demo-Projekt und überträgt keine Daten in das echte Projekt.

```powershell
npx --yes firebase-tools@15.35.0 emulators:start --only auth,firestore,storage --project demo-din-brief --config firebase.emulators.json
```

Nach dem Wiedereinschalten von `CLOUD_SYNC_ENABLED` in einem weiteren Terminal die interne Test-Vorschau starten:

```powershell
$env:PORT='4178'
$env:DIN_BRIEF_TEST_CLOUD='1'
npm run serve
```

Danach ausführen:

```powershell
npm test
npm run test:sync:rules
node tools/sync-smoke.cjs
node tools/account-management.cjs
node tools/account-readability.cjs
node tools/sync-smoke.cjs --packaged
```

Die gepackte Prüfung setzt einen vorherigen `npm run desktop:dist` voraus. Windows-Prüfungen verwenden ausschließlich eigene Testprofile, einschließlich geschützter Anmeldung, Neustart und Kontentrennung. Ergänzend wurde der echte Dienst mit zwei Windows-Testprofilen und künstlichen Daten geprüft; die temporären Auth-Konten und Online-Testdateien wurden anschließend entfernt. Prüfungen versenden keine Nachrichten an reale Benutzer.

Die Regeln lassen sich nach Prüfung separat veröffentlichen:

```powershell
firebase deploy --only firestore:rules,storage --project din-brief-studio
```

Grundlagen: [Firebase Auth REST](https://firebase.google.com/docs/reference/rest/auth), [Firestore REST und Berechtigungen](https://firebase.google.com/docs/firestore/use-rest-api), [Storage-Regeln mit Firestore](https://firebase.google.com/docs/storage/security/rules-conditions), [Windows-Anmeldeschutz mit Electron](https://www.electronjs.org/docs/latest/api/safe-storage).
