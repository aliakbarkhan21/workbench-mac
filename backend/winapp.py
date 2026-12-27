"""Build WorkBench.lnk, which starts the server without a console window."""

import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# The first interface can only save plain paths. The second accepts any language.
SCRIPT = """
$ErrorActionPreference = 'Stop'
$blank = Join-Path $env:TEMP 'WorkBench.lnk'
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($blank)
$link.TargetPath = "$env:WINDIR\\explorer.exe"
$link.Save()
Move-Item -Force -LiteralPath $blank -Destination $env:WB_ROOT
$folder = (New-Object -ComObject Shell.Application).NameSpace($env:WB_ROOT)
$link = $folder.ParseName('WorkBench.lnk').GetLink
$link.Path = "$env:WB_ROOT\\.venv\\Scripts\\pythonw.exe"
$link.Arguments = '-m backend.launcher --background'
$link.WorkingDirectory = $env:WB_ROOT
$link.Description = 'Start WorkBench'
$link.SetIconLocation("$env:WB_ROOT\\assets\\WorkBench.ico", 0)
$link.Save()
"""


def build(root=ROOT):
    link = root / "WorkBench.lnk"
    link.unlink(missing_ok=True)
    # The folder travels as a variable, so no character in it can break the script.
    subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", SCRIPT],
        env=os.environ | {"WB_ROOT": str(root)},
        check=True,
    )
    return link


if __name__ == "__main__":
    build()
    print("Created WorkBench.lnk")
