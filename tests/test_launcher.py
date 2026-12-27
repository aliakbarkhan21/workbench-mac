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
from backend.core import presence
root = Path(sys.argv[1])
presence.LIMIT = float(os.environ.get("IDLE_LIMIT", presence.LIMIT))
presence.STEP = 0.1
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


@pytest.fixture
def start(tmp_path):
    """Open WorkBench the way the app does. Returns the port and server process."""
    started = []

    def run():
        started.append(launch(tmp_path))
        return started[-1]

    yield run
    if not stopped(tmp_path, 0.1):
        os.kill(started[-1][1], signal.SIGTERM)


def launch(root):
    command = [sys.executable, "-c", SERVER, str(root)]
    starter = [
        sys.executable,
        "-c",
        "import sys; from backend.launcher import background; background(sys.argv[1:])",
        *command,
    ]
    subprocess.run(starter, cwd=launcher.ROOT, check=True, timeout=30)
    port, pid, _ = map(int, (root / "opened").read_text().splitlines()[-1].split())
    return port, pid


def stopped(root, seconds=10):
    for _ in range(int(seconds * 10)):
        if not (root / "port").exists():
            return True
        time.sleep(0.1)
    return False


def quit(port):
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


def open_tab(port):
    """Hold the connection a WorkBench page keeps while it is open."""
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    conn.request("GET", "/api/presence")
    response = conn.getresponse()
    assert response.status == 200
    assert response.readline().startswith(b":")
    return conn, response


def close_tab(tab):
    for part in reversed(tab):
        part.close()


def test_quits_after_the_last_tab_closes_and_starts_again(tmp_path, start, monkeypatch):
    monkeypatch.setenv("IDLE_LIMIT", "1.5")
    port, first = start()
    one, two = open_tab(port), open_tab(port)
    close_tab(one)
    assert not stopped(tmp_path, 4)
    close_tab(two)
    assert stopped(tmp_path)

    port, second = start()
    assert second != first
    assert get(port)["application"] == "WorkBench"
    assert stopped(tmp_path)


def test_quitting_ignores_open_tabs_and_reopening_starts_afresh(tmp_path, start):
    port, first = start()
    tab = open_tab(port)
    quit(port)
    port, second = start()
    assert second != first
    assert get(port)["application"] == "WorkBench"
    close_tab(tab)
    quit(port)
    assert stopped(tmp_path)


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

        quit(port)
        assert stopped(tmp_path)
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
