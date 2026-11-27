@echo off
rem Mo dau bo cai cho Windows: chi lo co "mot Python nao do" de chay cai_dat.py (phan tu kiem tra, de xuat va cai nam trong cai_dat.py).
rem   cai_dat.bat --kiem-tra       chi kiem tra va in ke hoach
rem   cai_dat.bat --cai [--yes]    cai phan con thieu
chcp 65001 >nul
cd /d "%~dp0"
set "PATH=%USERPROFILE%\.local\bin;%USERPROFILE%\.cargo\bin;%PATH%"
if exist ".venv\Scripts\python.exe" goto usevenv
where uv >nul 2>nul
if not errorlevel 1 goto useuv
where python >nul 2>nul
if errorlevel 1 goto needuv
python -c "import sys; sys.exit(0 if sys.version_info>=(3,8) else 1)" >nul 2>nul
if errorlevel 1 goto needuv
goto usepython

:usevenv
".venv\Scripts\python.exe" cai_dat.py %*
exit /b %errorlevel%

:useuv
uv run --no-project --python 3.12 cai_dat.py %*
exit /b %errorlevel%

:usepython
python cai_dat.py %*
exit /b %errorlevel%

:needuv
echo May chua co Python lan "uv".
echo Co may se cai "uv" (trinh quan ly Python, khoang 20 MB, khong can quyen quan tri) roi nho no tu tai Python 3.12.
if /i "%~1"=="--kiem-tra" (
  echo De cai, chay:  cai_dat.bat --cai
  exit /b 2
)
if /i "%~2"=="--yes" goto douv
if /i "%~1"=="--yes" goto douv
set /p A=Ban dong y cai "uv" khong? (g = dong y):
if /i not "%A%"=="g" (
  echo Da huy.
  exit /b 2
)
:douv
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://astral.sh/uv/install.ps1 | iex"
set "PATH=%USERPROFILE%\.local\bin;%USERPROFILE%\.cargo\bin;%PATH%"
where uv >nul 2>nul
if errorlevel 1 (
  echo Khong cai duoc "uv". Hay cai Python 3.12 tu python.org roi chay lai.
  exit /b 3
)
goto useuv
