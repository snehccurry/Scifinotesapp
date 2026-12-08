@echo off
REM Builds dist\SciFiNotes.exe (one file, no Python needed to run it).
REM Uses a private .venv-build folder so nothing is installed into your main Python.
cd /d "%~dp0"
if not exist .venv-build python -m venv .venv-build
.venv-build\Scripts\python -m pip install -q --upgrade pyinstaller pillow
.venv-build\Scripts\python tools\make_icon.py
.venv-build\Scripts\python -m PyInstaller --noconfirm --onefile --windowed --name SciFiNotes --icon assets\icon.ico --add-data "assets\icon.ico;assets" notesapp.py
echo.
echo Built: %~dp0dist\SciFiNotes.exe
pause
