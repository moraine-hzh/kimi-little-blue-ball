$ErrorActionPreference = 'Stop'
$appDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $appDir
$ws = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$shortcut = $ws.CreateShortcut([IO.Path]::Combine($desktop, 'Kimi小蓝球桌宠.lnk'))
$shortcut.TargetPath = Join-Path $rootDir 'Kimi小蓝球桌宠.exe'
$shortcut.WorkingDirectory = $rootDir
$shortcut.IconLocation = Join-Path $appDir '小蓝球图标.ico'
$shortcut.Description = '非官方 Kimi 小蓝球桌面宠物'
$shortcut.Save()
Write-Host 'Created desktop shortcut: Kimi小蓝球桌宠.lnk'
