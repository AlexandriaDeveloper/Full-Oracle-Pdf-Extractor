@echo off
cd /d "%~dp0"
set "APP_URL=http://127.0.0.1:5286"
powershell.exe -NoProfile -NonInteractive -Command "try { $app = Invoke-RestMethod ($env:APP_URL + '/health') -TimeoutSec 3 -MaximumRedirection 0 -ErrorAction Stop; if ($app -eq 'Full-Oracle-Pdf-Extractor') { exit 0 }; exit 2 } catch { if ($_.Exception.Response) { exit 2 }; exit 1 }"
if errorlevel 2 (
  echo Another service is using %APP_URL%.
  exit /b 2
)
if not errorlevel 1 (
  echo Already running at %APP_URL%
  if not defined NO_BROWSER start "" "%APP_URL%"
  exit /b 0
)
if not exist data\inventory.json (
  python scan.py
  if errorlevel 1 exit /b 1
)
echo %APP_URL%
dotnet run --project Web --configuration Release
