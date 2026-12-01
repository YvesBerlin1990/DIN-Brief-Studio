# Neue Version veröffentlichen

DIN-Brief Studio aktualisiert sich selbst: Die installierte App sucht beim Start und danach alle 6 Stunden nach einer neuen Version. Sie lädt sie im Hintergrund und installiert sie still beim nächsten Beenden. Ohne Internetverbindung läuft die App unverändert weiter. Unter **Hilfe → Nach Updates suchen** lässt sich gezielt prüfen, **Hilfe → Über DIN-Brief Studio** zeigt die installierte Version.

Die Updates kommen aus den Releases des **öffentlichen** Repositorys `YvesBerlin1990/DIN-Brief-Studio`. Dort werden neben dem Quellcode die Installer und die Update-Beschreibung `latest.yml` bereitgestellt. So braucht die installierte App keinen Zugangsschlüssel. Veröffentlicht wird lokal unter Windows, ohne GitHub-Actions-Minuten.

## Einmalig einrichten

Du brauchst Windows 11 x64, Node.js 24 mit npm, Git und die GitHub CLI (`gh`) im PATH. Der gesetzte `GH_TOKEN` authentifiziert auch die GitHub CLI. Bei aktiviertem E-Mail-Schutz verwende im Klon vor deinen Commits deine [GitHub-noreply-Adresse](https://docs.github.com/en/account-and-profile/concepts/email-addresses).

1. **Release-Ziel prüfen:** Das bestehende Repository `YvesBerlin1990/DIN-Brief-Studio` muss auf GitHub öffentlich sein. Es enthält den Quellcode und die Windows-Veröffentlichungen. Das Ziel ist in `package.json` → `build.publish` festgelegt.
2. **Token erstellen:** GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → „Generate new token“.
   - Repository access: **Only select repositories** → `DIN-Brief-Studio`
   - Permissions: **Contents: Read and write** (sonst nichts)
   - Ablaufdatum nach Wunsch. Den Token nicht ins Repository schreiben und nicht weitergeben.

## Jede neue Version

In PowerShell im Projektordner, mit committetem, sauberem Stand:

```powershell
npm version patch
```

Erhöht die Version (z. B. 0.11.0 → 0.11.1), übernimmt sie in Versions-Badge und README und legt einen Commit samt Tag an. Für größere Änderungen `npm version minor`.

Danach den aktuellen Veröffentlichungsbranch samt Tag pushen:

```powershell
git push --follow-tags origin HEAD
```

Quellcode und Releases liegen im selben Repository. Der Tag muss deshalb vor dem Upload vorhanden sein, damit GitHub die Veröffentlichung dem richtigen Commit zuordnet.

```powershell
$env:GH_TOKEN = [System.Net.NetworkCredential]::new('', (Read-Host 'GitHub-Token' -AsSecureString)).Password
```

Fragt den Token verdeckt ab und setzt ihn nur für dieses PowerShell-Fenster. Der Wert steht nicht im Befehlsverlauf.

```powershell
npm run release
```

Das Skript `tools/release/release.mjs`:

1. prüft, dass Windows läuft, der Token gesetzt ist, keine offenen Änderungen bestehen, das Release-Repository öffentlich erreichbar ist und die Version neuer ist als die zuletzt veröffentlichte. Außerdem muss der Tag `v<Version>` auf den aktuellen Commit zeigen und Branch wie Tag genau so auf GitHub liegen; sonst bricht es vor dem Build ab,
2. führt `npm run test:windows` aus (Build und alle Prüfungen mit der echten .exe); auch das Update-Ziel in `resources/app-update.yml` wird geprüft,
3. erstellt den Installer aus dieser App zunächst ohne Upload,
4. entpackt das App-Paket aus dem fertigen Installer und prüft dessen `resources/app-update.yml`, das Release-Ziel, `latest.yml`, die SHA-512-Prüfsumme und die Blockmap,
5. lädt genau die geprüften Dateien über die GitHub CLI in einen Entwurf, kontrolliert sie und veröffentlicht anschließend die Version. Danach bestätigt es Version und alle drei Dateien über die öffentliche GitHub-API. Bei Fehlern der Erstellung oder Installer-Prüfung wird nichts hochgeladen.

Der Build-Hook `tools/build/prepare-update-config.cjs` schreibt die Update-Konfiguration auch bei `--dir`-Builds. So ist sie bereits vorhanden, wenn der Installer später mit `--prepackaged` erstellt wird. `npm run test:installer` prüft einen bereits gebauten Installer separat.

Mit `npm run release -- --ohne-tests` werden die Windows-Bedienungsprüfungen übersprungen, wenn sie für diesen App-Stand bereits bestanden sind. Der Build und die Prüfung des fertigen Installers laufen weiterhin.

Ist ein Upload nach erfolgreicher Installer-Prüfung fehlgeschlagen, verwendet `npm run release -- --nur-upload` die bestehenden Dateien. Der Installer wird erneut entpackt und geprüft, aber nicht neu gebaut. Der Upload verwendet die GitHub CLI (`gh` muss im PATH liegen). Sie legt einen Entwurf an, lädt die geprüften Dateien hoch und veröffentlicht ihn erst nach Kontrolle aller drei Dateien. Ein vorhandener Entwurf derselben Version kann nach einem abgebrochenen Upload vervollständigt werden; eine bereits veröffentlichte Version wird nicht überschrieben.

## Release-Hinweise

Ohne Angabe erhält die Veröffentlichung einen allgemeinen Hinweistext. Eigene Hinweise übergibst du vor `npm run release` als Text oder Datei:

```powershell
$env:RELEASE_NOTES = 'Kurz beschreiben, was sich geändert hat.'
# oder
$env:RELEASE_NOTES_DATEI = 'C:\Pfad\zu\hinweise.md'
```

## Hinweise

- **Erste Umstellung:** Versionen bis 0.10.2 enthalten noch keine Update-Funktion. Wer sie nutzt, installiert die erste Version mit Updates einmal von Hand aus dem Release-Repository; danach läuft alles automatisch.
- **Kein Zurück:** Die App installiert nie eine ältere Version. Eine fehlerhafte Version wird durch eine neue, höhere Version ersetzt.
- **Signatur:** Der Installer ist nicht signiert. Updates funktionieren trotzdem; Windows SmartScreen kann bei der ersten Installation warnen („Weitere Informationen → Trotzdem ausführen“).
