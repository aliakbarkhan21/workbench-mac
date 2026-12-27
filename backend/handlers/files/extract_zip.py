import os
import time
import zipfile
import zlib
from lzma import LZMAError
from pathlib import PurePath

from backend.core.names import clean
from backend.jobs.errors import BadInput

from .archive import listing, open_zip, room
from .common import BLOCK, original, plural

COLUMNS = [
    {"label": "File"},
    {"label": "Size", "kind": "size"},
    {"label": "Status"},
]


def folder(name):
    return clean(PurePath(name).stem)


def browse(path, name, limits):
    with open_zip(path) as archive:
        entries = listing(archive, folder(name), limits)
    if not entries:
        raise BadInput("This ZIP contains no files.")
    blocked = sum(bool(e.problem) for e in entries)
    note = f"{plural(len(entries), 'file')} in this ZIP."
    if blocked:
        note += f" {blocked:,} can't be extracted safely."
    return {
        "note": note,
        "columns": COLUMNS,
        "rows": [
            {
                "cells": [
                    e.name,
                    e.info.file_size,
                    e.problem or ("Mac system file" if e.junk else "Ready"),
                ],
                "selected": not e.problem and not e.junk,
                "blocked": bool(e.problem),
            }
            for e in entries
        ],
    }


def chosen(text, entries):
    if not text:
        # Without a selection, leave out only the files macOS adds for itself.
        return [e for e in entries if not e.junk]
    picked = set()
    for part in text.split(","):
        first, _, last = part.partition("-")
        picked.update(range(int(first), min(int(last or first), len(entries) - 1) + 1))
    return [e for i, e in enumerate(entries) if i in picked]


def unpack(archive, entry, target):
    size = 0
    with archive.open(entry.info) as src, target.open("xb") as dest:
        while block := src.read(BLOCK):
            size += len(block)
            if size > entry.info.file_size:
                raise zipfile.BadZipFile
            dest.write(block)
    if size != entry.info.file_size:
        raise zipfile.BadZipFile
    try:
        stamp = time.mktime((*entry.info.date_time, 0, 0, -1))
        os.utime(target, (stamp, stamp))
    except (ValueError, OverflowError, OSError):
        pass


def run(paths, out, options, progress, limits, warn):
    names = []
    with open_zip(paths[0]) as archive:
        entries = listing(archive, folder(original(paths[0])), limits)
        picked = chosen(options.get("entries", ""), entries)
        blocked = sum(bool(e.problem) for e in picked)
        picked = [e for e in picked if not e.problem]
        if blocked:
            warn(
                f"Left out {plural(blocked, 'unsafe or unreadable entry', 'unsafe or unreadable entries')}."
            )
        if not picked:
            raise BadInput("No safe files to extract. Choose other entries.")
        total = sum(e.info.file_size for e in picked)
        # The combined download needs a second copy.
        room(out, total * 2)
        done = 0
        for e in picked:
            target = out / e.target
            target.parent.mkdir(parents=True, exist_ok=True)
            try:
                unpack(archive, e, target)
                names.append(e.target)
            except (
                zipfile.BadZipFile,
                zlib.error,
                LZMAError,
                EOFError,
                RuntimeError,
                NotImplementedError,
            ):
                target.unlink(missing_ok=True)
                warn(f"Skipped {e.name}. It is damaged inside the ZIP.")
            done += e.info.file_size
            progress(85 * done / max(1, total))
    if not names:
        raise BadInput("Every chosen file is damaged inside the ZIP. Copy it again.")
    return names
