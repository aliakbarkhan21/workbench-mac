import asyncio
import json
import mimetypes
import os
import shutil
import sys
import time
from contextlib import suppress
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException, Request
from fastapi.responses import Response, StreamingResponse

from backend.core.names import clean
from backend.core.registry import handlers, root, tools, validate_options
from backend.core.system import roomy
from backend.jobs.uploads import uploads

ACTIVE = ("queued", "running")


def problem(detail):
    raise HTTPException(400, detail)


def fresh(folder, name):
    """Create a new folder, numbered when the name is taken."""
    for n in range(10000):
        target = folder / (name if not n else f"{name} ({n})")
        try:
            target.mkdir()
            return target
        except FileExistsError:
            continue
    raise OSError()


def export(files, folder, root=None):
    folder = roomy(folder)
    folder.mkdir(parents=True, exist_ok=True)
    base = folder
    tops = {}
    for f in files:
        top, *inner = f.relative_to(root).parts if root else (f.name,)
        folder = base
        if inner:
            if top not in tops:
                tops[top] = fresh(base, top)
            folder = tops[top].joinpath(*inner[:-1])
            folder.mkdir(parents=True, exist_ok=True)
        for n in range(10000):
            target = folder / (f.name if not n else f"{f.stem} ({n}){f.suffix}")
            try:
                dest = target.open("xb")
            except FileExistsError:
                continue
            try:
                with dest, f.open("rb") as src:
                    shutil.copyfileobj(src, dest)
                modified = f.stat().st_mtime
                os.utime(target, (modified, modified))
            except BaseException:
                target.unlink(missing_ok=True)
                raise
            break
        else:
            raise OSError()


class Runner:
    def __init__(self, home, store):
        self.store = store
        self.base = roomy(home / "sessions")
        self.jobs = {}
        self.tasks = {}
        self.readers = {}
        self.leases = {}
        self.slots = asyncio.Semaphore(2)
        self.closing = False

    def active(self):
        return any(j["state"] in ACTIVE for j in self.jobs.values())

    def reading(self):
        """A download or save is under way. It can outlast its tab."""
        return any(self.readers.values())

    def sweep(self):
        now = time.time()
        self.leases = {k: v for k, v in self.leases.items() if v[1] > now}
        held = {k for k, _ in self.leases.values()}
        for key, j in list(self.jobs.items()):
            if key in held:
                continue
            if j.get("state") in ("error", "cancelled"):
                # Windows can hold a stopped worker's files for a moment longer.
                shutil.rmtree(self.base / key, ignore_errors=True)
            if j.get("expires", float("inf")) <= time.time() and not self.readers.get(
                key
            ):
                shutil.rmtree(self.base / key, ignore_errors=True)
                del self.jobs[key]
                self.readers.pop(key, None)

    async def cleanup(self):
        while True:
            self.sweep()
            await asyncio.sleep(3)

    async def stop(self):
        self.closing = True
        for t in list(self.tasks.values()):
            t.cancel()
        await asyncio.gather(*self.tasks.values(), return_exceptions=True)
        for _ in range(20):
            shutil.rmtree(self.base, ignore_errors=True)
            if not self.base.exists():
                break
            await asyncio.sleep(0.1)

    def result(self, key, index):
        j = self.jobs.get(key)
        if not j or j["state"] != "done" or not 0 <= index < len(j["files"]):
            raise HTTPException(
                404, "Result expired or unavailable. Run the tool again."
            )
        return self.base / key / "results" / j["files"][index]

    async def submit(self, request):
        async with uploads(
            request, self.base, max(m["limits"]["files"] for m in tools.values())
        ) as form:
            try:
                data = json.loads(form["data"])
                tool = data["tool"]
                opts = data["options"]
                items = data["items"]
            except (KeyError, TypeError, ValueError):
                problem("Invalid job request.")
            if tool not in handlers:
                problem("Unknown server tool.")
            m = tools[tool]
            validate_options(m, opts)
            limits = m["limits"]
            if not m["input"]["minFiles"] <= len(items) <= limits["files"]:
                problem(f"Check the number of files (maximum {limits['files']}).")
            if self.closing or len(self.tasks) >= 12:
                problem("Queue unavailable. Try again shortly.")
            key = uuid4().hex
            work = self.base / key
            inputs = work / "inputs"
            inputs.mkdir(parents=True)
            total = 0
            warnings = []
            sizes = []
            try:
                for i, item in enumerate(items):
                    if "job" in item:
                        src = self.result(item["job"], item["index"])
                        name = clean(src.name)
                        length = src.stat().st_size
                    elif "omitted" in item:
                        name = clean(item["omitted"])
                        length = int(item["bytes"])
                    else:
                        upload = form[f"file{i}"]
                        name = clean(upload.filename)
                        length = upload.size
                    if not length:
                        problem(f"{name} is empty. Choose a non-empty file.")
                    if (
                        length > limits["fileBytes"]
                        or total + length > limits["batchBytes"]
                    ):
                        single = length > limits["fileBytes"]
                        maximum = limits["fileBytes" if single else "batchBytes"]
                        kind = "file" if single else "batch"
                        warnings.append(
                            f"Skipped {name} ({length:,} bytes). The {kind} limit is {maximum:,} bytes. "
                            + (
                                "Choose a smaller file."
                                if single
                                else "Run it in a separate batch."
                            )
                        )
                        continue
                    if "omitted" in item:
                        problem("File missing. Select it again.")
                    dest = inputs / f"{i:03}_{name}"
                    if "job" in item:
                        os.link(src, dest)
                    else:
                        # Windows cannot move a file that is still open.
                        upload.file.close()
                        os.rename(upload.file.name, dest)
                        with suppress(KeyError, TypeError, ValueError, OverflowError):
                            modified = item["modified"] / 1000
                            os.utime(dest, (modified, modified))
                    if not sizes:
                        first = name
                    total += length
                    sizes.append(length)
                if len(sizes) < m["input"]["minFiles"]:
                    problem(
                        " ".join(warnings)
                        + f" Choose at least {m['input']['minFiles']} eligible files."
                    )
                job = {
                    "id": key,
                    "tool": tool,
                    "state": "queued",
                    "progress": 0,
                    "files": [],
                    "bundle": None,
                    "report": False,
                    "filename": first,
                    "warnings": warnings,
                    "inputSizes": sizes,
                }
                self.jobs[key] = job
                task = asyncio.create_task(self.run(job, opts))
                self.tasks[key] = task
                task.add_done_callback(lambda t: self.finish(job, t))
                return job
            except BaseException:
                shutil.rmtree(work, ignore_errors=True)
                raise

    def finish(self, j, t):
        key = j["id"]
        self.tasks.pop(key, None)
        if t.cancelled():
            j.update(state="cancelled")
        elif t.exception() or j["state"] in ACTIVE:
            j.update(
                state="error", error="Worker stopped unexpectedly. Try a smaller file."
            )
        if j["state"] != "done":
            shutil.rmtree(self.base / key, ignore_errors=True)
        else:
            shutil.rmtree(self.base / key / "inputs", ignore_errors=True)
        j["expires"] = time.time() + self.store.get()["settings"]["minutes"] * 60

    async def run(self, j, opts):
        async with self.slots:
            j.update(state="running", progress=2)
            secret = any(
                v.get("secret")
                for v in tools[j["tool"]]["options"]["properties"].values()
            )
            payload = json.dumps(
                {
                    "root": str(self.base / j["id"]),
                    "tool": j["tool"],
                    "options": opts,
                    "limits": tools[j["tool"]]["limits"],
                    "secret": secret,
                }
            ).encode()
            p = await asyncio.create_subprocess_exec(
                sys.executable,
                "-m",
                "backend.jobs.worker",
                cwd=root,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
            )
            try:
                async with asyncio.timeout(
                    tools[j["tool"]]["limits"]["timeoutSeconds"]
                ):
                    p.stdin.write(payload)
                    await p.stdin.drain()
                    p.stdin.close()
                    names = []
                    async for line in p.stdout:
                        msg = json.loads(line)
                        if "warning" in msg:
                            j["warnings"].append(msg["warning"])
                        if "progress" in msg:
                            j.update(progress=msg["progress"])
                        if "error" in msg:
                            j.update(state="error", error=msg["error"])
                        if "bundle" in msg:
                            j.update(bundle=msg["bundle"])
                        if "names" in msg:
                            names = msg["names"]
                    if await p.wait() == 0 and names:
                        self.store.recent(j["tool"], j["filename"])
                        j.update(
                            state="done",
                            progress=100,
                            files=names,
                            report=(self.base / j["id"] / "report.json").exists(),
                            outputSizes=[
                                (self.base / j["id"] / "results" / n).stat().st_size
                                for n in names
                            ],
                        )
            except TimeoutError:
                j.update(state="error", error="Time limit reached. Try smaller files.")
            finally:
                if p.returncode is None:
                    p.kill()
                    await p.wait()

    def routes(self, app):
        @app.get("/api/jobs")
        async def jobs():
            self.sweep()
            return list(reversed(self.jobs.values()))

        @app.post("/api/results/{key}/lease/{client}")
        async def lease(key: str, client: str, release: bool = False):
            # Hold while the recipient tool is open. Abandoned tabs age out.
            if release:
                self.leases.pop(client, None)
            else:
                self.result(key, 0)
                self.leases[client] = (key, time.time() + 120)
            return {}

        @app.post("/api/jobs")
        async def create_job(request: Request):
            return await self.submit(request)

        @app.post("/api/jobs/{key}/cancel")
        async def cancel(key: str):
            if key in self.tasks:
                self.tasks[key].cancel()
            return {}

        @app.get("/api/jobs/{key}/report")
        async def report(key: str):
            self.result(key, 0)
            path = self.base / key / "report.json"
            if not path.exists():
                raise HTTPException(404, "This result has no report.")
            return Response(path.read_bytes(), media_type="application/json")

        @app.get("/api/results/{key}/{index}")
        async def download(key: str, index: int, preview: bool = False):
            from urllib.parse import quote

            path = self.result(key, index)
            mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
            disposition = (
                "inline"
                if preview
                and mime
                in (
                    "image/jpeg",
                    "image/png",
                    "image/webp",
                    "image/avif",
                    "image/vnd.microsoft.icon",
                    "image/x-icon",
                    "application/pdf",
                )
                else "attachment"
            )
            self.readers[key] = self.readers.get(key, 0) + 1

            async def chunks():
                try:
                    with path.open("rb") as f:
                        while block := f.read(262144):
                            yield block
                finally:
                    self.readers[key] -= 1

            return StreamingResponse(
                chunks(),
                media_type=mime,
                headers={
                    "Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(path.name)}",
                    "Content-Length": str(path.stat().st_size),
                },
            )

        @app.post("/api/jobs/{key}/save")
        async def save(key: str):
            self.result(key, 0)
            files = [
                self.result(key, i)
                for i in range(len(self.jobs[key]["files"]))
                if i != self.jobs[key]["bundle"]
            ]
            folder = Path(self.store.get()["settings"]["folder"])
            if roomy(folder.resolve()).is_relative_to(roomy(self.base.resolve())):
                problem("Choose a folder outside temporary storage.")
            self.readers[key] = self.readers.get(key, 0) + 1
            try:
                await asyncio.to_thread(
                    export, files, folder, self.base / key / "results"
                )
            except OSError:
                problem(
                    "Could not save. Check the output folder, permissions and disk space."
                )
            finally:
                self.readers[key] -= 1
            return {"folder": str(folder)}
