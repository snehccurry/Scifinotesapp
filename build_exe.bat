@echo off
REM Builds dist\SciFiNotes.exe (one file, no Python needed to run it).
cd /d "%~dp0"
python -m pip install --upgrade pyinstaller
python -m PyInstaller --onefile --windowed --name SciFiNotes notesapp.py
echo.
echo Built: %~dp0dist\SciFiNotes.exe
pause
