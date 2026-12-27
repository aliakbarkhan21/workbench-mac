"""Where macOS and Windows differ outside the launcher."""

import mimetypes
import os
import sys
from pathlib import Path

WINDOWS = sys.platform == "win32"
SETUP = "setup.bat" if WINDOWS else "setup.command"

# Python reads these from the registry on Windows, where other programs change them.
# Browsers refuse a script that is served as plain text.
TYPES = {
    ".avif": "image/avif",
    ".css": "text/css",
    ".html": "text/html",
    ".ico": "image/vnd.microsoft.icon",
    ".jpg": "image/jpeg",
    ".js": "text/javascript",
    ".json": "application/json",
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".zip": "application/zip",
}


def fix_types():
    for suffix, kind in TYPES.items():
        mimetypes.add_type(kind, suffix)


def data_folder():
    if WINDOWS:
        local = os.environ.get("LOCALAPPDATA") or Path.home() / "AppData/Local"
        return Path(local) / "WorkBench"
    return Path.home() / "Library/Application Support/WorkBench"


def roomy(path):
    """Windows limits ordinary paths to 260 characters. This prefix lifts the limit."""
    text = str(path)
    if not WINDOWS or text.startswith("\\\\?\\"):
        return path
    text = os.path.abspath(text)
    if text.startswith("\\\\"):
        return Path("\\\\?\\UNC\\" + text[2:])
    return Path("\\\\?\\" + text)
