# Nimmt die frühere Webversion von DIN-Brief Studio vom Netz.
# Aufruf in PowerShell aus diesem Ordner:  .\abschalten.ps1                        (Schritt 1: Abschaltseite veröffentlichen)
#                                          .\abschalten.ps1 -Endgueltig             (Schritt 2: Hosting deaktivieren)
#                                          .\abschalten.ps1 -OnlineSpeicherSperren  (Firestore und Storage für alle sperren)
param([switch]$Endgueltig, [switch]$OnlineSpeicherSperren)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# $ErrorActionPreference greift nicht bei externen Programmen wie der Firebase CLI.
# Deshalb wird nach jedem Aufruf der Rückgabewert geprüft.
function Stop-BeiFehler([string]$Schritt) {
  if ($LASTEXITCODE -ne 0) {
    Write-Host "$Schritt ist fehlgeschlagen (Rückgabewert $LASTEXITCODE). Es wurde nichts als erledigt markiert; bitte die Meldung oben prüfen und erneut versuchen." -ForegroundColor Red
    exit 1
  }
}

if (-not (Get-Command firebase -ErrorAction SilentlyContinue)) {
  Write-Host 'Firebase CLI fehlt. Einmalig installieren mit:  npm install -g firebase-tools' -ForegroundColor Yellow
  exit 1
}
firebase login
Stop-BeiFehler 'Die Anmeldung bei Firebase'
if ($OnlineSpeicherSperren) {
  # Die App nutzt kein Online-Konto mehr. Gesperrte Regeln verhindern, dass der Speicher weiter beschrieben werden kann.
  firebase deploy --only firestore:rules,storage --project din-brief-studio
  Stop-BeiFehler 'Das Sperren von Firestore und Storage'
  Write-Host 'Firestore und Storage sind gesperrt. Bitte zusätzlich in der Firebase-Konsole unter Authentication die Anmeldung mit E-Mail und Passwort deaktivieren.' -ForegroundColor Green
} elseif ($Endgueltig) {
  firebase hosting:disable --project din-brief-studio
  Stop-BeiFehler 'Das Deaktivieren der Webseite'
  Write-Host 'Die Webseite ist jetzt deaktiviert.' -ForegroundColor Green
} else {
  firebase deploy --only hosting --project din-brief-studio
  Stop-BeiFehler 'Das Veröffentlichen der Abschaltseite'
  Write-Host 'Abschaltseite veröffentlicht. In etwa 2-4 Wochen mit  .\abschalten.ps1 -Endgueltig  endgültig abschalten.' -ForegroundColor Green
}
