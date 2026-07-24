# Firebase Hosting

Diese App kann als statische Website über Firebase Hosting veröffentlicht werden.
Der lokale `server.mjs` wird dafür nicht benötigt; Firebase liefert direkt die Dateien
aus `public/` aus.

## Voraussetzungen

- Google-/Firebase-Konto
- Firebase-Projekt in der Firebase Console
- Firebase CLI

## Einmalige Einrichtung

```powershell
npm install -g firebase-tools
firebase login
firebase use --add
```

Bei `firebase use --add` das Firebase-Projekt auswählen und als Alias z. B. `default`
verwenden. Dadurch entsteht lokal eine `.firebaserc`.

## Lokal testen

```powershell
firebase serve --only hosting
```

## Veröffentlichen

```powershell
firebase deploy --only hosting
```

Danach zeigt Firebase die öffentliche Hosting-URL an.

## Sicherheitskonfiguration

`firebase.json` setzt für alle Antworten eine Content Security Policy sowie
`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` und
`Cross-Origin-Opener-Policy`. `index.html` und der Service Worker werden nicht
langfristig zwischengespeichert; versionierte statische Dateien dürfen dagegen
langfristig im Browser-Cache bleiben.

Die Firebase-Webkonfiguration in `public/app.js` ist clientseitige
Projektidentifikation und kein geheimer Server-Schlüssel. Unabhängig davon
sollten API-Key-Beschränkungen, autorisierte Domains und die aktivierten
Authentifizierungsanbieter regelmäßig in der Firebase-/Google-Cloud-Konsole
geprüft werden.

Die Registrierung in der Oberfläche erstellt eigenständig Firebase-Auth-Konten.
Wenn das Studio nur für einen geschlossenen Personenkreis bestimmt ist, muss
die Selbstregistrierung zusätzlich organisatorisch oder über die
Authentifizierungskonfiguration eingeschränkt werden.
