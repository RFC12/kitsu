@echo off
chcp 65001 >nul
title Kitsu - modo prueba
cd /d "%~dp0"
where node >nul 2>nul || (start https://nodejs.org/es/download & echo Instala Node.js LTS y vuelve a intentarlo. & pause & exit /b 1)
if not exist node_modules call npm install
call npm start
