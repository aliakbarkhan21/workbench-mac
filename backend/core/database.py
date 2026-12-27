import json
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .names import clean
from .registry import tools

HOME = Path.home() / "Library/Application Support/WorkBench"


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    theme: Literal["light", "dark", "system"] = "system"
    folder: str = str(Path.home() / "Downloads/WorkBench")
    minutes: int = Field(default=60, ge=1, le=1440)


class Store:
    def __init__(self, home):
        home.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.path = home / "workbench.sqlite3"
        with closing(sqlite3.connect(self.path)) as c:
            c.executescript(
                "create table if not exists prefs(key text primary key,value text); create table if not exists recent(tool text primary key, filename text);"
            )

    def get(self):
        with closing(sqlite3.connect(self.path)) as c:
            p = dict(c.execute("select * from prefs"))
            return {
                "settings": Settings.model_validate_json(
                    p.get("settings", "{}")
                ).model_dump(),
                "favorites": json.loads(p.get("favorites", "[]")),
                "recent": [
                    {"tool": t, "filename": f}
                    for t, f in c.execute(
                        "select * from recent order by rowid desc limit 12"
                    )
                ],
            }

    def save(self, key, value):
        with closing(sqlite3.connect(self.path)) as c, c:
            c.execute("insert or replace into prefs values(?,?)", (key, value))

    def recent(self, key, name):
        if key not in tools:
            raise HTTPException(400, "Unknown tool.")
        with closing(sqlite3.connect(self.path)) as c, c:
            c.execute(
                "insert or replace into recent values(?,?)",
                (key, clean(name) if name else ""),
            )
            c.execute(
                "delete from recent where rowid not in (select rowid from recent order by rowid desc limit 12)"
            )


def routes(app, store):
    app.get("/api/preferences")(store.get)

    @app.post("/api/settings")
    def settings(s: Settings):
        path = Path(s.folder).expanduser()
        if not path.is_absolute() or path.is_file():
            raise HTTPException(400, "Enter an absolute folder path.")
        s.folder = str(path)
        store.save("settings", s.model_dump_json())
        return store.get()

    @app.post("/api/favorites")
    def favorites(ids: list[str]):
        if set(ids) - tools.keys():
            raise HTTPException(400, "Unknown tool.")
        store.save("favorites", json.dumps(ids))
        return store.get()

    @app.post("/api/recent")
    def recent(data: dict[str, str]):
        store.recent(data.get("tool"), data.get("filename", ""))
        return store.get()

    @app.post("/api/clear")
    def clear():
        with closing(sqlite3.connect(store.path)) as c, c:
            c.execute("delete from recent")
        return store.get()
