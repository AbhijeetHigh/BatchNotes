@echo off
setlocal

cd /d "%~dp0"

if not exist "backend\.env" if exist "backend\.env.example" (
  copy "backend\.env.example" "backend\.env" >nul
)
if not exist "frontend\.env.local" if exist "frontend\.env.example" (
  copy "frontend\.env.example" "frontend\.env.local" >nul
)

if not exist "backend\.venv\Scripts\python.exe" (
  echo Setting up Python virtual environment...
  python -m venv "backend\.venv"
  if errorlevel 1 (
    echo Failed to create backend\.venv. Make sure Python 3 is installed.
    pause
    exit /b 1
  )
  "backend\.venv\Scripts\python.exe" -m pip install -r "backend\requirements.txt"
  if errorlevel 1 (
    echo Failed to install backend Python dependencies.
    pause
    exit /b 1
  )
)

if not exist "frontend\node_modules" (
  echo Installing Next.js frontend dependencies...
  pushd "frontend"
  call npm install
  if errorlevel 1 (
    popd
    echo Failed to install frontend dependencies.
    pause
    exit /b 1
  )
  popd
)

echo Starting BatchNotes FastAPI Backend on http://localhost:8000 ...
start "BatchNotes Backend (8000)" /D "%~dp0backend" cmd /k ".venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000"

echo Starting BatchNotes Next.js Frontend on http://localhost:3000 ...
start "BatchNotes Frontend (3000)" /D "%~dp0frontend" cmd /k "npm run dev"

timeout /t 3 /nobreak >nul
start "" "http://localhost:3000"
