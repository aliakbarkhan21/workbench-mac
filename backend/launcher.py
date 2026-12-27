import asyncio
import fcntl
import http.client
import json
import os
import resource
import socket
import subprocess
import sys
import tempfile
import time

import uvicorn

from backend.core.database import HOME
from backend.main import ROOT, create


def bind():
    sock = socket.socket()
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("127.0.0.1", 8765))
    except OSError:
        sock.bind(("127.0.0.1", 0))
    sock.listen()
    return sock


def browse(port):
    subprocess.run(["/usr/bin/open", f"http://127.0.0.1:{port}/"], check=True)


def reopen():
    for _ in range(80):
        try:
            port = int((HOME / "port").read_text())
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=0.4)
            conn.request("GET", "/api/session")
            info = json.load(conn.getresponse())
            conn.close()
            if info.get("application") == "WorkBench":
                browse(port)
                return
        except (ValueError, OSError, http.client.HTTPException):
            pass
        time.sleep(0.1)
    raise SystemExit("WorkBench is starting or shutting down. Try again shortly.")


async def serve(sock):
    port = sock.getsockname()[1]

    def shutdown():
        server.should_exit = True

    server = uvicorn.Server(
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
    # An unlinked file keeps later server errors off disk and off a closed pipe.
    with tempfile.TemporaryFile() as errors:
        child = subprocess.Popen(
            command,
            cwd=ROOT,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=errors,
            start_new_session=True,
        )
        if child.stdout.readline() or child.wait() == 0:
            return
        errors.seek(0)
        lines = errors.read().decode(errors="replace").strip().splitlines()
    raise SystemExit(lines[-1] if lines else "The server stopped while starting.")


def allow_files(wanted=4096):
    """macOS allows 256 open files by default. A 500 file batch needs more."""
    soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    if hard != resource.RLIM_INFINITY:
        wanted = min(wanted, hard)
    if soft != resource.RLIM_INFINITY and soft < wanted:
        resource.setrlimit(resource.RLIMIT_NOFILE, (wanted, hard))


def main():
    os.umask(0o077)
    allow_files()
    if not (ROOT / "frontend/dist/index.html").exists():
        raise SystemExit("Run setup.command first.")
    HOME.mkdir(parents=True, exist_ok=True)
    with (HOME / "server.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return reopen()
        try:
            with bind() as sock:
                asyncio.run(serve(sock))
        finally:
            (HOME / "port").unlink(missing_ok=True)


if __name__ == "__main__":
    background() if "--background" in sys.argv[1:] else main()
