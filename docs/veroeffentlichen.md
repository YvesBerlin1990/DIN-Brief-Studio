# Neue Version veröffentlichen

DIN-Brief Studio aktualisiert sich selbst: Die installierte App sucht beim Start und danach alle 6 Stunden nach einer neuen Version. Sie lädt sie im Hintergrund und installiert sie still beim nächsten Beenden. Ohne Internetverbindung läuft die App unverändert weiter. Unter **Hilfe → Nach Updates suchen** lässt sich gezielt prüfen, **Hilfe → Über DIN-Brief Studio** zeigt die installierte Version.

Die Updates kommen aus dem **öffentlichen** Repository `YvesBerlin1990/DIN-Brief-Studio-Releases`. Dort liegen nur Installer und die Update-Beschreibung `latest.yml`, kein Quellcode. Der Quellcode bleibt in diesem privaten Repository. So braucht die App keinen Zugangsschlüssel. Veröffentlicht wird lokal unter Windows, ohne GitHub-Actions-Minuten.

## Einmalig einrichten

1. **Release-Repository anlegen:** Auf GitHub als `YvesBerlin1990` ein neues Repository `DIN-Brief-Studio-Releases` erstellen, Sichtbarkeit **Public**, mit README (z. B. „Installer für DIN-Brief Studio“). Der Name muss genau so lauten, weil die App ihn fest kennt (`package.json` → `build.publish`).
2. **Token erstellen:** GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → „Generate new token“.
   - Repository access: **Only select repositories** → `DIN-Brief-Studio-Releases`
   - Permissions: **Contents: Read and write** (sonst nichts)
   - Ablaufdatum nach Wunsch. Den Token nicht ins Repository schreiben und nicht weitergeben.

## Jede neue Version

In PowerShell im Projektordner, mit committetem, sauberem Stand:

```powershell
npm version patch
```

Erhöht die Version (z. B. 0.10.2 → 0.10.3) und legt einen Commit samt Tag an. Für größere Änderungen `npm version minor`.

```powershell
$env:GH_TOKEN = "hier-den-Token-einfügen"
```

Setzt den Token nur für dieses PowerShell-Fenster.

```powershell
npm run release
```

Das Skript `tools/release.mjs`:

1. prüft, dass Windows läuft, der Token gesetzt ist, keine offenen Änderungen bestehen und die Version neuer ist als die zuletzt veröffentlichte,
2. führt `npm run test:windows` aus (Build und alle Prüfungen mit der echten .exe); bei Fehlern wird **nichts** veröffentlicht,
3. erstellt den Installer aus genau dieser geprüften App und lädt ihn zusammen mit `latest.yml` als neue Veröffentlichung hoch.

Danach Commit und Tag pushen (`git push --follow-tags`). Alle installierten Apps erhalten das Update automatisch.

Mit `npm run release -- --ohne-tests` werden die Prüfungen übersprungen. Das ist nur für Notfälle gedacht.

## Hinweise

- **Erste Umstellung:** Versionen bis 0.10.2 enthalten noch keine Update-Funktion. Wer sie nutzt, installiert die erste Version mit Updates einmal von Hand aus dem Release-Repository; danach läuft alles automatisch.
- **Kein Zurück:** Die App installiert nie eine ältere Version. Eine fehlerhafte Version wird durch eine neue, höhere Version ersetzt.
- **Signatur:** Der Installer ist nicht signiert. Updates funktionieren trotzdem; Windows SmartScreen kann bei der ersten Installation warnen („Weitere Informationen → Trotzdem ausführen“).
