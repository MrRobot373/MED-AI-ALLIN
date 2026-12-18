@echo off
REM Start MED-AI on Windows without loading demo data again: http://localhost:8000
REM   scripts\run.bat          use the AI set in Settings
REM   scripts\run.bat --mock   also start the bundled test AI on port 9100
cd /d "%~dp0\.."
set PYTHONUTF8=1
if "%APP_ENV%"=="" set APP_ENV=demo
if not exist frontend\dist\index.html (pushd frontend && call npx vite build >nul && popd)
cd backend
if "%1"=="--mock" (
  start "MED-AI mock AI" /min .venv\Scripts\python -m app.devtools.mock_ai --port 9100
  timeout /t 3 >nul
)
echo Open http://localhost:8000
.venv\Scripts\uvicorn app.main:app --host 0.0.0.0 --port 8000
