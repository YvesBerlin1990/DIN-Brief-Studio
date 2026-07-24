Option Explicit

Dim fso, shell, appDir, codexNode, nodeExe, command

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

appDir = fso.GetParentFolderName(WScript.ScriptFullName)
codexNode = "C:\Users\yvesk\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
nodeExe = ""

If fso.FileExists(codexNode) Then
  nodeExe = codexNode
Else
  On Error Resume Next
  nodeExe = shell.Exec("cmd /c where node").StdOut.ReadLine
  On Error GoTo 0
End If

If Len(nodeExe) = 0 Then
  MsgBox "Node.js wurde nicht gefunden. Bitte starte die App aus Codex heraus oder installiere Node.js.", vbExclamation, "DIN-Brief Studio"
  WScript.Quit 1
End If

shell.CurrentDirectory = appDir
command = """" & nodeExe & """ """ & appDir & "\server.mjs"""
shell.Run command, 0, False

WScript.Sleep 900
shell.Run "http://127.0.0.1:4173/", 1, False
