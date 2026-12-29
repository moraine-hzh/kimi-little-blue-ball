@echo off
set "APP_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%APP_DIR%app\CreateShortcut.ps1"
if errorlevel 1 (
  echo Failed to create shortcut. You can still double-click the launcher EXE directly.
) else (
  echo Desktop shortcut created successfully.
)
pause
