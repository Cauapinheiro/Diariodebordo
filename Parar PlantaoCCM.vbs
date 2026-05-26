' ─── Parar PlantaoCCM.vbs ─────────────────────────────────────
' Para o servidor Plantão CCM localizado na porta 8770.
' ──────────────────────────────────────────────────────────────

Dim oShell, ret
Set oShell = CreateObject("WScript.Shell")

' Executa o comando e aguarda terminar (True = aguardar)
ret = oShell.Run( _
    "powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -Command " & _
    """$c = Get-NetTCPConnection -LocalPort 8770 -ErrorAction SilentlyContinue;" & _
    " if ($c) { Stop-Process -Id $c.OwningProcess -Force }""", _
    0, True)

MsgBox "Servidor parado.", 64, "Plantao CCM"

Set oShell = Nothing
