import base64
import http.client
import json
import os
import plistlib
import signal
import subprocess
import sys
import time
from pathlib import PurePosixPath

import pytest
from PIL import Image

from backend import launcher, macapp, winapp

# Runs the real launcher against a temporary home, recording browser opens.
SERVER = """
import os, sys
from pathlib import Path
from backend import launcher
root = Path(sys.argv[1])
(root / "dist/frontend/dist").mkdir(parents=True, exist_ok=True)
(root / "dist/frontend/dist/index.html").touch()
launcher.ROOT = root / "dist"
launcher.HOME = root
real = launcher.create
launcher.create = lambda port, shutdown: real(port, home=root, shutdown=shutdown)
def browse(port):
    with (root / "opened").open("a") as f:
        session = os.getsid(0) if hasattr(os, "getsid") else 0
        f.write(f"{port} {os.getpid()} {session}\\n")
launcher.browse = browse
launcher.main()
"""


def get(port):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    conn.request("GET", "/api/session")
    return json.load(conn.getresponse())


def test_background_server_outlives_starter_and_reopens(tmp_path):
    command = [sys.executable, "-c", SERVER, str(tmp_path)]
    starter = [
        sys.executable,
        "-c",
        "import sys; from backend.launcher import background; background(sys.argv[1:])",
        *command,
    ]
    subprocess.run(starter, cwd=launcher.ROOT, check=True, timeout=30)
    port, pid, session = map(int, (tmp_path / "opened").read_text().split())
    try:
        if sys.platform != "win32":
            assert session == pid != os.getsid(0)
        assert get(port)["application"] == "WorkBench"

        subprocess.run(starter, cwd=launcher.ROOT, check=True, timeout=30)
        opens = (tmp_path / "opened").read_text().splitlines()
        assert [int(line.split()[0]) for line in opens] == [port, port]

        token = get(port)["token"]
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        conn.request(
            "POST",
            "/api/quit",
            headers={
                "Origin": f"http://127.0.0.1:{port}",
                "X-Workbench": token,
                "Content-Length": "0",
            },
        )
        assert json.load(conn.getresponse()) == {"warning": False}
        conn.close()
        for _ in range(100):
            if not (tmp_path / "port").exists():
                break
            time.sleep(0.1)
        assert not (tmp_path / "port").exists()
    except BaseException:
        os.kill(pid, signal.SIGTERM)
        raise


def test_background_reports_why_it_failed():
    with pytest.raises(SystemExit, match="^Run setup.command first.$"):
        launcher.background(
            [sys.executable, "-c", "raise SystemExit('Run setup.command first.')"]
        )


@pytest.mark.skipif(sys.platform != "darwin", reason="needs macOS osacompile")
def test_app_builds_and_rebuilds(tmp_path):
    root = tmp_path / 'My "Tools" & Ali\'s'
    root.mkdir()
    macapp.build(root)
    app = macapp.build(root)
    source = subprocess.run(
        ["/usr/bin/osadecompile", str(app)], capture_output=True, text=True, check=True
    ).stdout
    assert "backend.launcher --background" in source
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    assert info["CFBundleIconFile"] == "WorkBench"
    subprocess.run(["/usr/bin/codesign", "--verify", str(app)], check=True)


@pytest.mark.skipif(sys.platform != "win32", reason="needs Windows shortcuts")
def test_shortcut_builds_and_rebuilds(tmp_path):
    root = tmp_path / "Ali's & Łukasz 工具"
    root.mkdir()
    winapp.build(root)
    link = winapp.build(root)
    # PowerShell writes ASCII so the console code page cannot change the answer.
    script = """
$folder = (New-Object -ComObject Shell.Application).NameSpace($env:ROOT)
$link = $folder.ParseName('WorkBench.lnk').GetLink
$icon = ''
[void]$link.GetIconLocation([ref]$icon)
$found = @($link.Path, $link.Arguments, $link.WorkingDirectory)
$bytes = [Text.Encoding]::UTF8.GetBytes($found -join '|')
[Convert]::ToBase64String($bytes)
"""
    answer = subprocess.run(
        ["powershell", "-NoProfile", "-Command", script],
        env=os.environ | {"ROOT": str(root)},
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    target, arguments, folder = base64.b64decode(answer).decode().split("|")
    assert link == root / "WorkBench.lnk"
    assert target == str(root / ".venv/Scripts/pythonw.exe")
    assert arguments == "-m backend.launcher --background"
    assert folder == str(root)


def test_icon_has_every_windows_size():
    with Image.open(winapp.ROOT / "assets/WorkBench.ico") as icon:
        assert {(16, 16), (32, 32), (48, 48), (256, 256)} <= icon.info["sizes"]


def test_app_uses_the_workbench_icon(tmp_path, monkeypatch):
    app = tmp_path / "WorkBench.app"
    (app / "Contents/Resources").mkdir(parents=True)
    plist = app / "Contents/Info.plist"
    plist.write_bytes(
        plistlib.dumps(
            {
                "CFBundleIconFile": "applet",
                "CFBundleIconName": "applet",
                "CFBundleExecutable": "applet",
            }
        )
    )
    signed = []
    monkeypatch.setattr(
        macapp.subprocess, "run", lambda args, **kwargs: signed.append(args)
    )
    macapp.add_icon(app)
    assert plistlib.loads(plist.read_bytes()) == {
        "CFBundleIconFile": "WorkBench",
        "CFBundleExecutable": "applet",
    }
    assert signed[0][-1] == str(app)
    with Image.open(app / "Contents/Resources/WorkBench.icns") as icon:
        assert {(16, 16, 2), (512, 512, 2)} <= set(icon.info["sizes"])


def test_app_script_escapes_the_folder():
    assert r'quoted form of "/a \"b\" \\c"' in macapp.script(
        PurePosixPath('/a "b" \\c')
    )
