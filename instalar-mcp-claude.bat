@echo off
chcp 65001 >nul
title Estúdio Flowsvaldim — Instalar Módulo MCP no Claude Desktop

echo ====================================================================
echo   Estúdio Flowsvaldim — Instalador do Módulo MCP para Claude Desktop
echo ====================================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERRO] Node.js nao encontrado. Instale o Node.js 22 em https://nodejs.org/
    pause
    exit /b 1
)

echo [1/2] Instalando dependencias do servidor MCP...
pushd "%~dp0mcp-server"
call npm install
if %errorlevel% neq 0 (
    popd
    echo [ERRO] Falha ao instalar dependencias do modulo MCP.
    pause
    exit /b 1
)

echo.
echo [2/2] Opcional: informe o caminho da sua pasta "Estudio-Flowsvaldim-Dados"
echo (Ex: E:\Estudio-Flowsvaldim-Dados se voce usa no pendrive)
echo Ou pressione ENTER para usar a deteccao automatica:
set "CUSTOM_DIR="
set /p CUSTOM_DIR="Pasta de dados (Enter = automatico): "

if "%CUSTOM_DIR%"=="" (
    node scripts\configurar-claude-desktop.mjs
) else (
    node scripts\configurar-claude-desktop.mjs --data-dir "%CUSTOM_DIR%"
)
popd

echo.
pause
