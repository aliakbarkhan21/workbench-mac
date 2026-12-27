@echo off
setlocal
cd /d "%~dp0"
where uv >nul 2>nul || goto missing
where npm >nul 2>nul || goto missing
call uv sync --frozen || goto failed
.venv\Scripts\python.exe -c "import pymupdf" 2>nul || goto runtime
cd frontend
call npm ci --no-audit --no-fund || goto failed
call npm run build || goto failed
cd ..
.venv\Scripts\python.exe -m backend.winapp || goto failed
echo.
echo Setup finished. Open the WorkBench shortcut in this folder to start.
echo You can right-click it to pin it to the taskbar or Start.
pause
exit /b 0

:missing
echo WorkBench needs uv and Node.js. Install both with these commands:
echo.
echo   winget install --id astral-sh.uv -e
echo   winget install --id OpenJS.NodeJS.LTS -e
echo.
echo Then close this window and open setup.bat again.
pause
exit /b 1

:runtime
echo The PDF tools need the Microsoft Visual C++ runtime. Install it with this command:
echo.
echo   winget install --id Microsoft.VCRedist.2015+.x64 -e
echo.
echo Then open setup.bat again.
pause
exit /b 1

:failed
echo.
echo Setup did not finish. If WorkBench is running, choose Quit WorkBench in Settings.
echo Check the internet connection, then open setup.bat again.
pause
exit /b 1
