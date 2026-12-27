@echo off
setlocal
chcp 65001 >nul
title 多球称量系统 - 答辩演示
pushd "%~dp0" || goto failed

node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 18 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
    echo 未找到可用的 Node.js 18 或更高版本。请安装后重新双击本脚本。
    echo 临时离线演示可直接打开 index.html，竞速对战需要 Node.js。
    goto failed
)

node.exe server\launch.js
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo 启动未完成，请检查上方提示。
pause
exit /b 1
