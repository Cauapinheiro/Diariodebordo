@echo off
:: ─── Iniciar com terminal.bat ──────────────────────────────────
:: FALLBACK — use este arquivo se o .vbs não funcionar.
:: Abre o servidor normalmente com janela de terminal visível.
:: NÃO feche esta janela enquanto estiver usando o sistema.
:: ──────────────────────────────────────────────────────────────
title Plantao CCM — Servidor
cd /d "%~dp0"
echo.
echo  Iniciando Plantao CCM...
echo  Nao feche esta janela.
echo.
powershell.exe -ExecutionPolicy Bypass -File "%~dp0PlantaoCCM.ps1"
pause
