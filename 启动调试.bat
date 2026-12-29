@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules (
  echo 正在安装运行依赖……
  call npm install
  if errorlevel 1 (echo 依赖安装失败。& pause & exit /b 1)
)
call npm start
if errorlevel 1 pause
