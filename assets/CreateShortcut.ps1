param(
  [string]$LauncherName = '',
  [string]$ShortcutName = 'Kimi小蓝球桌宠'
)
$ErrorActionPreference = 'Stop'
$appDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $appDir
if (-not $LauncherName) {
  if (Test-Path (Join-Path $rootDir 'Kimi小蓝球桌宠.exe')) { $LauncherName = 'Kimi小蓝球桌宠.exe' } else { $LauncherName = 'KimiLittleBlueBall.exe' }
}
$ws = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$shortcut = $ws.CreateShortcut([IO.Path]::Combine($desktop, ($ShortcutName + '.lnk')))
$shortcut.TargetPath = Join-Path $rootDir $LauncherName
$shortcut.WorkingDirectory = $rootDir
$shortcut.IconLocation = Join-Path $appDir 'app.ico'
$shortcut.Description = 'Unofficial Kimi little blue ball desktop pet'
$shortcut.Save()
Write-Host ('Created desktop shortcut: ' + $ShortcutName + '.lnk')
