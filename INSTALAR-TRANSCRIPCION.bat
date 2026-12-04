@echo off
chcp 65001 >nul
title Kitsu - Instalar motor de Transcripcion
echo.
echo   ============================================================
echo     Kitsu - Motores de Transcripcion y Traduccion (locales)
echo   ============================================================
echo.
echo   Esto instala faster-whisper + captura de audio del PC.
echo   Requiere Python (si no lo tienes: https://www.python.org/downloads/)
echo.

set "TOOLS=%USERPROFILE%\kitsu-tools"
set "VENV=%TOOLS%\wvenv"

where py >nul 2>nul && (set "PYCMD=py -3") || (
  where python >nul 2>nul || (
    echo   [X] No encontre Python. Instalalo desde https://www.python.org/downloads/
    echo       Marca "Add Python to PATH" al instalar, y vuelve a ejecutar este archivo.
    pause & exit /b 1
  )
  set "PYCMD=python"
)

if not exist "%VENV%\Scripts\python.exe" (
  echo   [1/3] Creando entorno aislado en %TOOLS% ...
  %PYCMD% -m venv "%VENV%"
)

echo   [2/3] Instalando faster-whisper + soundcard (puede tardar unos minutos)...
"%VENV%\Scripts\python.exe" -m pip install --upgrade pip
"%VENV%\Scripts\python.exe" -m pip install faster-whisper soundcard numpy
if errorlevel 1 goto err

echo   [3/3] Aceleracion por GPU NVIDIA (CUDA) - opcional pero recomendado...
"%VENV%\Scripts\python.exe" -m pip install nvidia-cublas-cu12 nvidia-cudnn-cu12

echo   [+] Traductor de documentos e imagenes (Word, Excel, PowerPoint, PDF, capturas)...
"%VENV%\Scripts\python.exe" -m pip install lxml PyMuPDF Pillow winsdk

echo.
echo   [OK] Listo! Abre Kitsu y usa "Transcripcion" desde el menu del zorro.
echo        La PRIMERA transcripcion descarga el modelo (~500 MB) una sola vez.
echo.
pause
exit /b 0

:err
echo.
echo   Algo fallo instalando los paquetes. Revisa tu conexion e intenta de nuevo.
pause
exit /b 1
