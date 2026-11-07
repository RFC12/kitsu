@echo off
chcp 65001 >nul
title Kitsu - construir el .exe
cd /d "%~dp0"

echo.
echo   ==============================================
echo     Kitsu  -  construyendo tu zorrito .exe
echo   ==============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   No encontre Node.js en tu PC.
  echo   Se abrira la pagina de descarga: instala la version LTS
  echo   y luego vuelve a dar doble clic a este archivo.
  start https://nodejs.org/es/download
  pause
  exit /b 1
)

echo   [1/3] Descargando Electron y herramientas (solo la primera vez)...
call npm install
if errorlevel 1 goto error

echo.
echo   [2/3] Compilando el ayudante de voz (kitsu-stt)...
where dotnet >nul 2>nul
if errorlevel 1 (
  echo   NOTA: No encontre .NET SDK; Kitsu funcionara, pero la voz por microfono
  echo   quedara desactivada. Instala .NET 8 Desktop desde https://dotnet.microsoft.com/download
) else (
  call dotnet publish native\kitsu-stt\kitsu-stt.csproj -c Release -o native\kitsu-stt\out
  if errorlevel 1 (
    echo   Aviso: no pude compilar el ayudante de voz; Kitsu seguira sin voz por microfono.
  )
)

echo.
echo   [3/3] Creando Kitsu.exe ...
call npm run dist
if errorlevel 1 goto error

echo.
echo   Listo! Tus archivos estan en la carpeta "dist":
echo     - Kitsu-Portable-4.21.2.exe   (se abre directo, sin instalar)
echo     - Kitsu-Instalador-4.21.2.exe (instala con acceso directo)
start "" "%~dp0dist"
pause
exit /b 0

:error
echo.
echo   Algo fallo. Copia el texto de arriba y pidele ayuda a Claude.
pause
exit /b 1
