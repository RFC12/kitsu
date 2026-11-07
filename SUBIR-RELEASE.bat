@echo off
chcp 65001 >nul
title Kitsu - Subir actualizacion a GitHub (auto)
cd /d "%~dp0"

echo.
echo   ==========================================================
echo     Kitsu - Publicar una actualizacion en GitHub (auto)
echo   ==========================================================
echo.
echo   Esto compila Kitsu y SUBE la release al repo publico
echo   "kitsu-releases" para que todos los Kitsu instalados
echo   se actualicen solos.
echo.

if "%GH_TOKEN%"=="" (
  echo   Necesito un token de GitHub con permiso "repo".
  echo   ^(GitHub - Settings - Developer settings - Personal access tokens^)
  echo.
  set /p GH_TOKEN=Pega tu token y pulsa Enter:
)
if "%GH_TOKEN%"=="" (
  echo   [X] Sin token no puedo subir. Cancelado.
  pause & exit /b 1
)

where node >nul 2>nul || ( echo   [X] Falta Node.js: https://nodejs.org/es/download & pause & exit /b 1 )

echo.
echo   [1/2] Instalando dependencias...
call npm install
if errorlevel 1 goto err

echo.
echo   [2/2] Compilando y subiendo la release...
call npx electron-builder --win portable nsis --x64 --publish always
if errorlevel 1 goto err

echo.
echo   [OK] Release subida. Los Kitsu instalados se actualizaran solos.
pause
exit /b 0

:err
echo.
echo   Algo fallo. Revisa el token y tu conexion e intenta de nuevo.
pause
exit /b 1
