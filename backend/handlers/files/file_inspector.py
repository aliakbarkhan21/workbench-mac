import codecs
import json
import re
import warnings
from pathlib import PurePath

import pikepdf
from PIL import Image
from pillow_heif import register_heif_opener

from backend.jobs.errors import BadInput

from .archive import open_zip
from .common import BLOCK, original, plural, report, spreadsheet

COLUMNS = [
    {"label": "File"},
    {"label": "Type"},
    {"label": "Size", "kind": "size"},
    {"label": "Extension"},
    {"label": "Details"},
]
DAMAGED = "Damaged or incomplete"
# Start of file, type name and usual extensions. The first extension is the suggestion.
SIGNATURES = [
    (b"\x89PNG\r\n\x1a\n", "PNG image", "png"),
    (b"\xff\xd8\xff", "JPEG image", "jpg jpeg jpe jfif"),
    (b"GIF87a", "GIF image", "gif"),
    (b"GIF89a", "GIF image", "gif"),
    (b"II*\0", "TIFF image", "tif tiff dng"),
    (b"MM\0*", "TIFF image", "tif tiff dng"),
    (b"8BPS", "Photoshop document", "psd"),
    (b"\0\0\1\0", "Icon", "ico"),
    (b"icns", "Mac icon", "icns"),
    (b"%PDF-", "PDF document", "pdf ai"),
    (b"{\\rtf", "Rich text", "rtf"),
    (
        b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1",
        "Older Office document",
        "doc xls ppt msg msi",
    ),
    (b"\x1f\x8b", "Gzip archive", "gz tgz"),
    (b"BZh", "Bzip2 archive", "bz2 tbz"),
    (b"\xfd7zXZ\0", "XZ archive", "xz txz"),
    (b"\x28\xb5\x2f\xfd", "Zstandard archive", "zst"),
    (b"7z\xbc\xaf\x27\x1c", "7-Zip archive", "7z"),
    (b"Rar!\x1a\x07", "RAR archive", "rar"),
    (b"ID3", "MP3 audio", "mp3"),
    (b"\xff\xfb", "MP3 audio", "mp3"),
    (b"\xff\xf3", "MP3 audio", "mp3"),
    (b"fLaC", "FLAC audio", "flac"),
    (b"OggS", "Ogg media", "ogg oga ogv opus"),
    (b"MThd", "MIDI file", "mid midi"),
    (b"\x1a\x45\xdf\xa3", "Matroska or WebM video", "mkv webm mka"),
    (b"SQLite format 3\0", "SQLite database", "sqlite sqlite3 db"),
    (b"wOFF", "Web font", "woff"),
    (b"wOF2", "Web font", "woff2"),
    (b"OTTO", "OpenType font", "otf"),
    (b"\0\1\0\0\0", "TrueType font", "ttf"),
    (b"bplist00", "Property list", "plist"),
    (b"\xcf\xfa\xed\xfe", "Mac program", ""),
    (b"\xca\xfe\xba\xbe", "Mac program or Java class", ""),
    (b"\x7fELF", "Linux program", ""),
    (b"MZ", "Windows program", "exe dll sys"),
]
BRANDS = [
    ("avif avis", "AVIF image", "avif"),
    ("heic heix hevc hevx mif1 msf1", "HEIC image", "heic heif"),
    ("qt", "QuickTime video", "mov qt"),
    ("M4A M4B", "MPEG-4 audio", "m4a m4b"),
]
PACKAGES = [
    ("word/document.xml", "Word document", "docx docm dotx"),
    ("xl/workbook.xml", "Excel workbook", "xlsx xlsm xltx"),
    ("ppt/presentation.xml", "PowerPoint presentation", "pptx pptm potx"),
    ("AndroidManifest.xml", "Android app", "apk"),
    ("META-INF/container.xml", "EPUB book", "epub"),
    ("META-INF/MANIFEST.MF", "Java archive", "jar war"),
]


def binary(path, head):
    if head[4:8] == b"ftyp":
        brands = head[8 : max(16, min(len(head), int.from_bytes(head[:4])))]
        found = {
            brands[i : i + 4].decode("latin-1").strip()
            for i in range(0, len(brands), 4)
        }
        for names, label, extensions in BRANDS:
            if found & set(names.split()):
                return label, extensions
        return "MPEG-4 video", "mp4 m4v"
    if head[:4] == b"RIFF":
        for mark, label, extensions in (
            (b"WEBP", "WebP image", "webp"),
            (b"WAVE", "WAV audio", "wav"),
            (b"AVI ", "AVI video", "avi"),
        ):
            if head[8:12] == mark:
                return label, extensions
    if head[:2] == b"BM" and int.from_bytes(head[2:6], "little") == path.stat().st_size:
        return "BMP image", "bmp"
    if head[257:262] == b"ustar":
        return "TAR archive", "tar"
    for start, label, extensions in SIGNATURES:
        if head.startswith(start):
            return label, extensions
    return None


def package(path):
    try:
        with open_zip(path) as archive:
            names = [i.filename for i in archive.infolist() if not i.is_dir()]
    except BadInput:
        return "ZIP archive", "zip", DAMAGED
    for member, label, extensions in PACKAGES:
        if member in names:
            return label, extensions, ""
    return "ZIP archive", "zip", plural(len(names), "file")


def text(path):
    """Return the encoding and line count, or None for binary data."""
    with path.open("rb") as f:
        start = f.read(4)
        wide = start[:2] in (codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)
        encoding = "utf-16" if wide else "utf-8-sig"
        decoder = codecs.getincrementaldecoder(encoding)()
        f.seek(0)
        lines, last = 0, ""
        try:
            while block := f.read(BLOCK):
                part = decoder.decode(block)
                if re.search(r"[\0-\x08\x0e-\x1a\x1c-\x1f]", part):
                    return None
                lines += part.count("\n")
                last = part[-1:] or last
            decoder.decode(b"", final=True)
        except UnicodeError:
            return None
    lines += last not in ("", "\n")
    return ("UTF-16" if wide else "UTF-8"), lines


def textual(path, head):
    found = text(path)
    if not found:
        return None
    encoding, lines = found
    details = f"{plural(lines, 'line')}, {encoding}"
    start = head.decode("utf-8", "ignore").lstrip("\ufeff \t\r\n").lower()
    if start.startswith(("{", "[")) and path.stat().st_size <= 5_000_000:
        try:
            json.loads(path.read_bytes())
            return "JSON", "json geojson ipynb webmanifest map", details
        except (ValueError, RecursionError):
            pass
    if re.match(
        r"(<\?xml[^>]*>\s*)?(<!--.*?-->\s*)*(<!doctype svg[^>]*>\s*)?<svg\b",
        start,
        re.DOTALL,
    ):
        return "SVG image", "svg", details
    if start.startswith(("<!doctype html", "<html")):
        return "HTML page", "html htm xhtml", details
    # Many formats are plain text, so their extension is not judged.
    return ("XML" if start.startswith("<?xml") else "Text"), None, details


def picture(path):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            with Image.open(path) as im:
                frames = getattr(im, "n_frames", 1)
                size = f"{im.width:,} × {im.height:,} px"
        return size + (f", {frames:,} frames" if frames > 1 else "")
    except Image.DecompressionBombError:
        return "Very large picture"
    except Exception:  # noqa: BLE001 - codecs raise many different errors
        return DAMAGED


def pages(path):
    try:
        with pikepdf.open(path, attempt_recovery=False) as pdf:
            return plural(len(pdf.pages), "page")
    except pikepdf.PasswordError:
        return "Password protected"
    except pikepdf.PdfError:
        return DAMAGED


def inspect(path):
    with path.open("rb") as f:
        head = f.read(4096)
    if head[:4] in (b"PK\x03\x04", b"PK\x05\x06"):
        return package(path)
    if known := binary(path, head):
        label, extensions = known
        details = ""
        if label.endswith(" image"):
            details = picture(path)
        elif label == "PDF document":
            details = pages(path)
        return label, extensions, details
    return textual(path, head) or ("Unknown binary data", None, "")


def extension(name, extensions):
    actual = PurePath(name).suffix[1:].lower()
    usual = (extensions or "").split()
    if not usual:
        return "Not checked"
    if actual in usual:
        return "Matches"
    return f"Should be .{usual[0]}" if actual else f"Missing, use .{usual[0]}"


def run(paths, out, options, progress, limits, warn):
    register_heif_opener()
    rows = []
    for i, path in enumerate(paths):
        label, extensions, details = inspect(path)
        name = original(path)
        rows.append(
            (name, label, path.stat().st_size, extension(name, extensions), details)
        )
        progress(95 * (i + 1) / len(paths))
    wrong = sum(r[3].startswith("Should be") for r in rows)
    note = f"{plural(len(rows), 'file')} checked."
    if wrong:
        note += (
            " 1 has an extension that doesn't match its content."
            if wrong == 1
            else f" {wrong:,} have extensions that don't match their content."
        )
    report(out, note, COLUMNS, rows)
    spreadsheet(out / "file-report.csv", COLUMNS, rows)
    return ["file-report.csv"]
