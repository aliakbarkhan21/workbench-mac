import stat
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

from backend.core.names import clean

from .common import BLOCK, original, plural, report, unique

COLUMNS = [
    {"label": "File"},
    {"label": "Size", "kind": "size"},
    {"label": "In the ZIP", "kind": "size"},
]


def run(paths, out, options, progress, limits, warn):
    name = clean(options["name"])
    if name.lower().endswith(".zip"):
        name = clean(name[:-4])
    name += ".zip"
    method = ZIP_STORED if options["compression"] == "store" else ZIP_DEFLATED
    total = sum(p.stat().st_size for p in paths)
    done = 0
    used = set()
    with ZipFile(out / name, "w") as archive:
        for path in paths:
            info = ZipInfo.from_file(
                path, unique(original(path), used), strict_timestamps=False
            )
            info.compress_type = method
            info.create_system = 3
            # Uploaded copies are private to this app. Extracted files should not be.
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            with path.open("rb") as src, archive.open(info, "w") as dest:
                while block := src.read(BLOCK):
                    dest.write(block)
                    done += len(block)
                    progress(95 * done / total)
        rows = [(i.filename, i.file_size, i.compress_size) for i in archive.infolist()]
    packed = (out / name).stat().st_size
    change = round(100 * (1 - packed / total))
    note = f"{plural(len(rows), 'file')} packed."
    if change > 0:
        note += f" The ZIP is {change}% smaller than the originals."
    elif packed > total:
        note += " These files don't get smaller in a ZIP."
    report(out, note, COLUMNS, rows)
    return [name]
