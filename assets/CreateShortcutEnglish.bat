@echo off
set "APP_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%APP_DIR%app\CreateShortcut.ps1" -LauncherName "KimiLittleBlueBall.exe" -ShortcutName "Kimi Little Blue Ball"
if errorlevel 1 (
  echo Failed to create shortcut. You can still double-click KimiLittleBlueBall.exe directly.
) else (
  echo Desktop shortcut created: Kimi Little Blue Ball.lnk
)
pause
