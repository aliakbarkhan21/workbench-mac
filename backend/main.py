import asyncio
import secrets
import shutil
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from backend.core import presence
from backend.core.database import HOME, Store, routes
from backend.core.registry import tools
from backend.core.system import fix_types
from backend.jobs.runner import Runner
from backend.jobs.preview import preview

ROOT = Path(__file__).resolve().parents[1]
fix_types()
TOKEN = secrets.token_urlsafe(32)


def create(port=8765, home=HOME, shutdown=None):
    store = Store(home)
    runner = Runner(home, store)
    present = presence.Presence()

    async def quit_when_left():
        while not present.idle(runner.active(), runner.reading()):
            await asyncio.sleep(presence.STEP)
        runner.closing = True
        shutdown()

    @asynccontextmanager
    async def lifespan(app):
        if runner.base.exists():
            shutil.rmtree(runner.base)
        tasks = [asyncio.create_task(runner.cleanup())]
        if shutdown:
            tasks.append(asyncio.create_task(quit_when_left()))
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            await runner.stop()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    host = f"127.0.0.1:{port}"

    @app.middleware("http")
    async def guard(request: Request, call_next):
        h = request.headers
        if (
            h.getlist("host") != [host]
            or h.getlist("origin") not in ([], ["http://" + host])
            or h.get("sec-fetch-site", "none") not in ("none", "same-origin")
        ):
            return JSONResponse({}, 403)
        present.seen()
        path = request.url.path
        if request.method not in ("GET", "HEAD"):
            if h.get("origin") != "http://" + host or h.get("x-workbench") != TOKEN:
                return JSONResponse({}, 403)
            limit = (
                max(t["limits"]["batchBytes"] for t in tools.values()) + 1024**2
                if path == "/api/jobs" or path.startswith("/api/preview/")
                else 65536
            )
            if (
                not h.get("content-length", "").isdigit()
                or int(h["content-length"]) > limit
                or "transfer-encoding" in h
            ):
                return JSONResponse(
                    {"detail": "Upload exceeds the batch limit. Select fewer files."},
                    413,
                )
        try:
            res = await call_next(request)
        except Exception:  # noqa: BLE001 - do not echo input values from request exceptions
            return JSONResponse(
                {
                    "detail": "Unable to complete this action. Check available space and permissions."
                },
                500,
            )
        res.headers.update(
            {
                "Content-Security-Policy": "default-src 'self'; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "no-store",
                "Referrer-Policy": "no-referrer",
            }
        )
        return res

    @app.exception_handler(RequestValidationError)
    async def invalid(request, exc):
        return JSONResponse({"detail": "Invalid request. Check your inputs."}, 422)

    @app.get("/api/session")
    def session():
        if runner.closing:
            raise HTTPException(503, "WorkBench is shutting down.")
        return {"application": "WorkBench", "token": TOKEN}

    @app.get("/api/presence")
    async def tab():
        """Open tabs hold this response. Closing the last one ends it."""

        async def hold():
            present.tabs += 1
            try:
                yield ": open\n\n"
                while not runner.closing:
                    await asyncio.sleep(0.5)
                yield "event: quit\ndata:\n\n"
            finally:
                present.tabs -= 1

        return StreamingResponse(hold(), media_type="text/event-stream")

    @app.post("/api/goodbye")
    def goodbye():
        present.goodbye()
        return {}

    @app.get("/api/tools")
    def catalog():
        return list(tools.values())

    app.state.runner = runner
    runner.routes(app)

    @app.post("/api/preview/{tool}")
    async def image_preview(tool: str, request: Request):
        return await preview(runner, request, tool)

    @app.post("/api/quit")
    async def quit(force: bool = False):
        if runner.active() and not force:
            return {"warning": True}
        runner.closing = True
        if shutdown:
            asyncio.get_running_loop().call_later(0.2, shutdown)
        return {"warning": False}

    routes(app, store)
    app.mount(
        "/", StaticFiles(directory=ROOT / "frontend/dist", html=True, check_dir=False)
    )
    return app
