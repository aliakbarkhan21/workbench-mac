from pathlib import PurePath

import pymupdf

from backend.handlers.files.common import original, unique
from backend.jobs.errors import BadInput

from .common import each, open_pdf

MAX_FILES = 1000
KEEP = ("jpeg", "jpg", "png")


def export(doc, xref, mask, target):
    """Write one picture and return its extension. JPEG data is copied unchanged."""
    found = doc.extract_image(xref)
    if found["ext"] in KEEP and not mask:
        extension = found["ext"].replace("jpeg", "jpg")
        target.with_name(target.name + "." + extension).write_bytes(found["image"])
        return extension
    pixels = pymupdf.Pixmap(doc, xref)
    if pixels.colorspace is None or pixels.colorspace.n != 3:
        pixels = pymupdf.Pixmap(pymupdf.csRGB, pixels)
    if mask:
        cover = pymupdf.Pixmap(doc, mask)
        if (cover.width, cover.height) != (pixels.width, pixels.height):
            cover = pymupdf.Pixmap(cover, pixels.width, pixels.height, None)
        if pixels.alpha:
            pixels = pymupdf.Pixmap(pixels, 0)
        pixels = pymupdf.Pixmap(pixels, cover)
    pixels.save(target.with_name(target.name + ".png"))
    return "png"


def run(paths, out, options, progress, limits, warn):
    used = set()

    def work(path):
        names = []
        skipped = failed = 0
        with open_pdf(path, limits) as doc:
            found = {}
            for page in doc:
                for item in page.get_images(full=True):
                    found.setdefault(item[0], (item[1], item[2], item[3], page.number))
            stem = PurePath(original(path)).stem
            for xref, (mask, w, h, page) in found.items():
                if options["small"] and min(w, h) < 32:
                    skipped += 1
                    continue
                if w * h > limits["pixels"]:
                    failed += 1
                    continue
                if len(names) >= MAX_FILES:
                    warn(f"Stopped after {MAX_FILES:,} pictures. Split the PDF first.")
                    break
                base = unique(f"{stem}-p{page + 1}-{len(names) + 1}", used)
                try:
                    names.append(base + "." + export(doc, xref, mask, out / base))
                except Exception:  # noqa: BLE001 - one unreadable picture must not stop the rest
                    failed += 1
        if failed:
            warn(
                f"{original(path)}: {failed:,} unreadable or oversized pictures were left out."
            )
        if not names:
            raise BadInput(
                f"This PDF has no pictures larger than 32 pixels. {skipped:,} small ones were skipped."
                if skipped
                else "This PDF has no pictures to extract. Use PDF to Images to export whole pages."
            )
        return names

    return each(paths, progress, warn, work)
