
' ─── Iniciar PlantaoCCM.vbs ───────────────────────────────────
' Inicia o servidor sem abrir janela de terminal.
' Coloque este arquivo na pasta de Inicialização do Windows para
' que suba automaticamente com o login.
' ──────────────────────────────────────────────────────────────

Dim oShell, oFSO, scriptDir, ps1Path

Set oShell = CreateObject("WScript.Shell")
Set oFSO   = CreateObject("Scripting.FileSystemObject")

' Encontra o PlantaoCCM.ps1 na mesma pasta deste .vbs
scriptDir = oFSO.GetParentFolderName(WScript.ScriptFullName)
ps1Path   = scriptDir & "\PlantaoCCM.ps1"

If Not oFSO.FileExists(ps1Path) Then
    MsgBox "Arquivo não encontrado:" & vbCrLf & ps1Path & vbCrLf & vbCrLf & _
           "Verifique se este .vbs está na mesma pasta que PlantaoCCM.ps1.", _
           16, "Plantão CCM — Erro"
    WScript.Quit
End If

' Inicia PowerShell completamente oculto
oShell.Run "powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden " & _
           "-NonInteractive -File """ & ps1Path & """", 0, False

Set oShell = Nothing
Set oFSO   = Nothing
