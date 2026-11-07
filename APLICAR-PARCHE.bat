@echo off
chcp 65001 >nul
title Kitsu - aplicar parche v4.21.2
cd /d "%~dp0"

echo.
echo   ==============================================
echo     Kitsu v3  -  aplicando actualizacion
echo   ==============================================
echo.
echo   Tus ajustes y tu sesion de ChatGPT NO se pierden:
echo   se guardan en tu cuenta de Windows, no en esta carpeta.
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   Falta Node.js. Se abrira la pagina de descarga.
  echo   Instala la version LTS y vuelve a ejecutar este archivo.
  start https://nodejs.org/es/download
  pause & exit /b 1
)

echo   [1/2] Actualizando componentes...
call npm install
if errorlevel 1 goto error

echo.
echo   [2/2] Creando el nuevo Kitsu.exe ...
call npm run dist
if errorlevel 1 goto error

echo.
echo   Listo! En la carpeta "dist" tienes el Kitsu v4.21.2:
echo     - Kitsu-Portable-4.21.2.exe
echo     - Kitsu-Instalador-4.21.2.exe
echo.
echo   Si lo instalaste antes, ejecuta el instalador para reemplazar
echo   la version anterior. El portable solo reemplaza el .exe viejo.
start "" "%~dp0dist"
pause
exit /b 0

:error
echo.
echo   Algo fallo. Copia el texto de arriba y pidele ayuda a Claude.
pause
exit /b 1
