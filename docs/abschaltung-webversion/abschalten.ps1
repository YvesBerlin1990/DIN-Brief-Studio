# Nimmt die frühere Webversion von DIN-Brief Studio vom Netz.
# Aufruf in PowerShell aus diesem Ordner:  .\abschalten.ps1            (Schritt 1: Abschaltseite veröffentlichen)
#                                          .\abschalten.ps1 -Endgueltig (Schritt 2: Hosting deaktivieren)
param([switch]$Endgueltig)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command firebase -ErrorAction SilentlyContinue)) {
  Write-Host 'Firebase CLI fehlt. Einmalig installieren mit:  npm install -g firebase-tools' -ForegroundColor Yellow
  exit 1
}
firebase login
if ($Endgueltig) {
  firebase hosting:disable --project din-brief-studio
  Write-Host 'Die Webseite ist jetzt deaktiviert.' -ForegroundColor Green
} else {
  firebase deploy --only hosting --project din-brief-studio
  Write-Host 'Abschaltseite veröffentlicht. In etwa 2-4 Wochen mit  .\abschalten.ps1 -Endgueltig  endgültig abschalten.' -ForegroundColor Green
}
