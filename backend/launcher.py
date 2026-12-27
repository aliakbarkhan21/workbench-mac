import asyncio
import http.client
import json
import os
import socket
import subprocess
import sys
import tempfile
import time

import uvicorn

from backend.core.database import HOME
from backend.core.system import SETUP, WINDOWS
from backend.main import ROOT, create

if WINDOWS:
    import msvcrt
else:
    import fcntl
    import resource


def bind():
    sock = socket.socket()
    # On Windows SO_REUSEADDR would let another program take over the port.
    option = socket.SO_EXCLUSIVEADDRUSE if WINDOWS else socket.SO_REUSEADDR
    sock.setsockopt(socket.SOL_SOCKET, option, 1)
    try:
        sock.bind(("127.0.0.1", 8765))
    except OSError:
        sock.bind(("127.0.0.1", 0))
    sock.listen()
    return sock


def browse(port):
    url = f"http://127.0.0.1:{port}/"
    if WINDOWS:
        os.startfile(url)
    else:
        subprocess.run(["/usr/bin/open", url], check=True)


def claim(lock):
    """Hold the lock until the process ends. Raises OSError when it is taken."""
    if WINDOWS:
        lock.seek(0)
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)


def reopen():
    """Show the server that is already running. Returns False if none answers."""
    try:
        port = int((HOME / "port").read_text())
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=0.4)
        conn.request("GET", "/api/session")
        info = json.load(conn.getresponse())
        conn.close()
    except (ValueError, OSError, http.client.HTTPException):
        return False
    if info.get("application") != "WorkBench":
        return False
    browse(port)
    return True


def claim_or_reopen(lock):
    """Returns True when this process should serve. Waits out one that is quitting."""
    for _ in range(80):
        try:
            claim(lock)
            return True
        except OSError:
            if reopen():
                return False
        time.sleep(0.1)
    raise SystemExit("WorkBench is starting or shutting down. Try again shortly.")


class Server(uvicorn.Server):
    async def shutdown(self, sockets=None):
        # Open tabs hold a response that ends only once the app is closing.
        self.config.app.state.runner.closing = True
        await super().shutdown(sockets)


async def serve(sock):
    port = sock.getsockname()[1]

    def shutdown():
        server.should_exit = True

    server = Server(
        uvicorn.Config(
            create(port, shutdown=shutdown),
            access_log=False,
            proxy_headers=False,
            log_level="warning",
            ws="none",
        )
    )
    task = asyncio.create_task(server.serve(sockets=[sock]))
    while not server.started and not task.done():
        await asyncio.sleep(0.05)
    if server.started:
        (HOME / "port").write_text(str(port))
        browse(port)
        print(
            f"WorkBench running on http://127.0.0.1:{port}/ — Quit from Settings.",
            flush=True,
        )
    await task


def background(command=(sys.executable, "-m", "backend.launcher")):
    """Start the server in its own session, then return once it is ready."""
    # A hidden console of its own keeps the server and its workers off the screen.
    detached = (
        {
            "creationflags": subprocess.CREATE_NO_WINDOW
            | subprocess.CREATE_NEW_PROCESS_GROUP
        }
        if WINDOWS
        else {"start_new_session": True}
    )
    # An unlinked file keeps later server errors off disk and off a closed pipe.
    with tempfile.TemporaryFile() as errors:
        child = subprocess.Popen(
            command,
            cwd=ROOT,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=errors,
            **detached,
        )
        if child.stdout.readline() or child.wait() == 0:
            return
        errors.seek(0)
        lines = errors.read().decode(errors="replace").strip().splitlines()
    raise SystemExit(lines[-1] if lines else "The server stopped while starting.")


def allow_files(wanted=4096):
    """macOS allows 256 open files by default. A 500 file batch needs more."""
    if WINDOWS:
        return
    soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    if hard != resource.RLIM_INFINITY:
        wanted = min(wanted, hard)
    if soft != resource.RLIM_INFINITY and soft < wanted:
        resource.setrlimit(resource.RLIMIT_NOFILE, (wanted, hard))


def main():
    os.umask(0o077)
    allow_files()
    if not (ROOT / "frontend/dist/index.html").exists():
        raise SystemExit(f"Run {SETUP} first.")
    HOME.mkdir(parents=True, exist_ok=True)
    with (HOME / "server.lock").open("a") as lock:
        if not claim_or_reopen(lock):
            return
        try:
            with bind() as sock:
                asyncio.run(serve(sock))
        finally:
            (HOME / "port").unlink(missing_ok=True)


def alert(reason):
    import ctypes

    error_icon = 0x10
    ctypes.windll.user32.MessageBoxW(
        None, reason, "WorkBench could not start", error_icon
    )


if __name__ == "__main__":
    try:
        background() if "--background" in sys.argv[1:] else main()
    except (Exception, SystemExit) as reason:
        # The Windows shortcut has no console to show this in.
        if WINDOWS and sys.stderr is None:
            alert(str(reason))
        raise
