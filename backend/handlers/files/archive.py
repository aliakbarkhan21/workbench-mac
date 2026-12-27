"""Read ZIP directories defensively. Every tool that opens a ZIP goes through here."""

import re
import shutil
import stat
import zipfile
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import PurePosixPath

from backend.core.names import clean
from backend.jobs.errors import BadInput

from .common import size

MAX_ENTRIES = 5000
MAX_DIRECTORY = 16 * 1024**2
# Ordinary text rarely passes 20:1. Small archives may compress better without harm.
MAX_RATIO = 200
RATIO_FLOOR = 100_000_000
METHODS = (
    zipfile.ZIP_STORED,
    zipfile.ZIP_DEFLATED,
    zipfile.ZIP_BZIP2,
    zipfile.ZIP_LZMA,
)


@dataclass
class Entry:
    info: zipfile.ZipInfo
    name: str
    target: str
    problem: str = ""
    junk: bool = False


@contextmanager
def open_zip(path):
    try:
        with path.open("rb") as f:
            # zipfile loads the whole directory at once, so check its size first.
            end = zipfile._EndRecData(f)
            if not end:
                raise BadInput("This is not a readable ZIP file.")
            if end[zipfile._ECD_SIZE] > MAX_DIRECTORY:
                raise BadInput(
                    f"This ZIP lists too many files. The limit is {MAX_ENTRIES:,}."
                )
            archive = zipfile.ZipFile(f)
            with archive:
                yield archive
    except (zipfile.BadZipFile, OSError, ValueError, NotImplementedError) as exc:
        raise BadInput(
            "This ZIP is damaged or incomplete. Download or copy it again."
        ) from exc


def decode(info):
    name = info.orig_filename
    if not info.flag_bits & 0x800:
        # Finder writes UTF-8 names without the flag, which zipfile reads as CP437.
        try:
            name = name.encode("cp437").decode("utf-8")
        except UnicodeError:
            pass
    return name


def fault(info, name):
    parts = name.replace("\\", "/").split("/")
    kind = stat.S_IFMT(info.external_attr >> 16)
    if "\0" in name or parts[0] == "" or re.match(r"[A-Za-z]:", name) or ".." in parts:
        return "Blocked: unsafe path"
    if kind == stat.S_IFLNK:
        return "Blocked: symbolic link"
    if kind not in (0, stat.S_IFREG):
        return "Blocked: special file"
    if info.flag_bits & 0x41:
        return "Blocked: password protected"
    if info.compress_type not in METHODS:
        return "Blocked: unsupported compression"
    return ""


def place(info, name, files, folders):
    """Choose a safe path inside the results. Repeated names get a number."""
    parts = [clean(p) for p in name.replace("\\", "/").split("/") if p not in ("", ".")]
    if not parts:
        return "", "Blocked: unsafe path"
    path = PurePosixPath(*parts)
    parents = {str(p).casefold() for p in path.parents} - {"."}
    if parents & files or str(path).casefold() in folders:
        return "", "Blocked: conflicts with another entry"
    if len(str(path).encode()) > 600:
        return "", "Blocked: path too long"
    base, n = path, 0
    while str(path).casefold() in files | folders:
        n += 1
        path = base.with_name(f"{base.stem} ({n}){base.suffix}")
    files.add(str(path).casefold())
    folders |= parents
    return str(path), ""


def listing(archive, stem, limits):
    infos = [i for i in archive.infolist() if not i.is_dir()]
    if len(infos) > MAX_ENTRIES:
        raise BadInput(
            f"This ZIP contains {len(infos):,} files. The limit is {MAX_ENTRIES:,}."
        )
    total = sum(i.file_size for i in infos)
    packed = sum(i.compress_size for i in infos)
    if total > RATIO_FLOOR and total > packed * MAX_RATIO:
        raise BadInput(
            f"This looks like an archive bomb: {size(packed)} unpacks to {size(total)}. Nothing was extracted."
        )
    if total > limits["batchBytes"]:
        raise BadInput(
            f"This ZIP unpacks to {size(total)}. The limit is {size(limits['batchBytes'])}."
        )
    entries, files, folders = [], set(), set()
    for info in infos:
        name = decode(info)
        problem = fault(info, name)
        target = ""
        if not problem:
            target, problem = place(info, name, files, folders)
        junk = name.startswith("__MACOSX/") or name.split("/")[-1] == ".DS_Store"
        entries.append(Entry(info, name, target, problem, junk))
    # Give loose files a folder of their own, unless the ZIP already has one.
    tops = {
        PurePosixPath(e.target).parts[0] for e in entries if e.target and not e.junk
    }
    nested = all("/" in e.target for e in entries if e.target and not e.junk)
    if not (nested and len(tops) == 1):
        for e in entries:
            if e.target:
                e.target = f"{stem}/{e.target}"
    return entries


def room(folder, needed):
    if shutil.disk_usage(folder).free < needed:
        raise BadInput("Not enough free disk space to extract this ZIP.")
