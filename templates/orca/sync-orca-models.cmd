@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
set "NoDefaultCurrentDirectoryInExePath=1"
node.exe "%~dp0orca\sync-models.mjs" --apply
set "result=%errorlevel%"
echo.
pause
exit /b %result%
