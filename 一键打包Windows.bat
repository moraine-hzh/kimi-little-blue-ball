@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo 未找到 Node.js，请先安装 Node.js 20 或更高版本。& pause & exit /b 1)
if not exist node_modules (
  echo 正在安装构建依赖……
  call npm install
  if errorlevel 1 (echo 依赖安装失败。& pause & exit /b 1)
)
call npm run pack:win
if errorlevel 1 (echo 打包失败。& pause & exit /b 1)
echo.
echo 打包完成，请在 dist 文件夹中查看压缩包。
pause
