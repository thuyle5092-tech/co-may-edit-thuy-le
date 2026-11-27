@echo off
rem Bam dup file nay de mo CO MAY EDIT trong trinh duyet.
chcp 65001 >nul
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" mo_co_may.py
  goto end
)
echo Co may chua duoc cai. Dang chay bo cai tu kiem tra...
call cai_dat.bat --cai
if errorlevel 1 goto end
".venv\Scripts\python.exe" mo_co_may.py
:end
pause
