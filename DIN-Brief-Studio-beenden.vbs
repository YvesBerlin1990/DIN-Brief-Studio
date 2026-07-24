Option Explicit

Dim fso, appDir, service, processes, process, commandLine, stopped

Set fso = CreateObject("Scripting.FileSystemObject")

appDir = LCase(fso.GetParentFolderName(WScript.ScriptFullName))
stopped = 0

Set service = GetObject("winmgmts:\\.\root\cimv2")
Set processes = service.ExecQuery("Select * from Win32_Process Where Name = 'node.exe'")

For Each process In processes
  commandLine = ""
  If Not IsNull(process.CommandLine) Then commandLine = LCase(process.CommandLine)

  If InStr(commandLine, "server.mjs") > 0 And InStr(commandLine, appDir) > 0 Then
    process.Terminate
    stopped = stopped + 1
  End If
Next

If stopped = 0 Then
  MsgBox "DIN-Brief Studio war nicht im Hintergrund aktiv.", vbInformation, "DIN-Brief Studio"
Else
  MsgBox "DIN-Brief Studio wurde beendet.", vbInformation, "DIN-Brief Studio"
End If
