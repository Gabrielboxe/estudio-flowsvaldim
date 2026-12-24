@echo off
chcp 65001 >nul
title Estúdio Flowsvaldim — Gerador de Executável (.exe)

echo ==============================================================
echo   Estúdio Flowsvaldim — Gerando Executáveis para Windows
echo ==============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERRO] Node.js nao encontrado. Instale o Node.js 22 em https://nodejs.org/
    pause
    exit /b 1
)

echo [1/3] Instalando dependencias...
call npm install
if %errorlevel% neq 0 (
    echo [ERRO] Falha ao instalar dependencias.
    pause
    exit /b 1
)

echo.
echo [2/3] Baixando FFmpeg e compilando executaveis (.exe)...
call npm run pack:exe
if %errorlevel% neq 0 (
    echo [ERRO] Falha ao gerar os executaveis.
    pause
    exit /b 1
)

echo.
echo [3/3] Concluido com sucesso!
echo Os executaveis foram salvos na pasta "release\":
echo   - Estudio-Flowsvaldim-Portable-1.1.0.exe (Portatil - sem instalacao)
echo   - Estudio-Flowsvaldim-Instalador-1.1.0.exe (Instalador Windows)
echo.
explorer "%~dp0release"
pause
