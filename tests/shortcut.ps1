# Opens WorkBench.lnk like a double-click, then checks the server, its windows and quitting.
$ErrorActionPreference = 'Stop'
$port = "$env:LOCALAPPDATA\WorkBench\port"
Invoke-Item "$PSScriptRoot\..\WorkBench.lnk"
foreach ($i in 1..120) { if (Test-Path $port) { break }; Start-Sleep -Milliseconds 500 }
$url = "http://127.0.0.1:$(Get-Content $port)"
$session = Invoke-RestMethod "$url/api/session"
if ($session.application -ne 'WorkBench') { throw 'WorkBench did not answer.' }
$script = (Invoke-WebRequest -UseBasicParsing "$url/").Content -match 'src="([^"]+\.js)"' | ForEach-Object { $Matches[1] }
$type = (Invoke-WebRequest -UseBasicParsing "$url$script").Headers['Content-Type']
if ("$type" -notmatch 'javascript') { throw "Scripts are served as $type." }
$shown = Get-Process python, pythonw -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0
if ($shown) { throw 'A console window is open.' }
$headers = @{ Origin = $url; 'X-Workbench' = $session.token }
Invoke-RestMethod "$url/api/quit" -Method Post -Headers $headers -Body '' | Out-Null
foreach ($i in 1..60) { if (-not (Test-Path $port)) { break }; Start-Sleep -Milliseconds 500 }
if (Test-Path $port) { throw 'WorkBench did not quit.' }
Write-Host 'Shortcut, server and quit passed.'
