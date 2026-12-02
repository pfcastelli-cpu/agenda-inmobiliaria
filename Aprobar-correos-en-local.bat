@echo off
cd /d "%~dp0"
title Aprobar correos en local
echo Encendiendo el modo local... (para apagarlo, cierra esta ventana o pulsa Ctrl+C)
call npm run aprobar
pause
