@echo off
setlocal enabledelayedexpansion

set "JAVAC_BIN=javac"
set "JAVA_BIN=java"

where javac >nul 2>nul
if errorlevel 1 (
  if exist "C:\Program Files\BlueJ\jdk\bin\javac.exe" (
    set "JAVAC_BIN=C:\Program Files\BlueJ\jdk\bin\javac.exe"
    set "JAVA_BIN=C:\Program Files\BlueJ\jdk\bin\java.exe"
  ) else (
    echo Error: javac not found on PATH and BlueJ JDK not found.
    pause
    exit /b 1
  )
)

cd /d "%~dp0"
if not exist "backend\out" mkdir "backend\out"

echo Compiling BatchNotes Java backend...
dir /s /b "backend\src\*.java" > "backend\sources.txt"
"%JAVAC_BIN%" -encoding UTF-8 -d "backend\out" @"backend\sources.txt"
if errorlevel 1 (
  del "backend\sources.txt" >nul 2>nul
  echo Compilation failed.
  pause
  exit /b 1
)
del "backend\sources.txt" >nul 2>nul

echo Starting BatchNotes server on http://localhost:8080/ ...
"%JAVA_BIN%" -cp "backend\out" com.batchnotes.BatchNotesServer
pause
