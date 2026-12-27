from pathlib import Path, PurePath

import pymupdf

from backend.handlers.files.common import original, unique
from backend.jobs.errors import BadInput

from .common import each, open_pdf, save, signed

DATA = Path(__file__).resolve().parents[2] / "data"
DPI = 300
MAX_PIXELS = 40_000_000


def scanned(page):
    return not page.get_text().strip() and bool(
        page.get_images() or page.get_drawings()
    )


def recognize(page):
    """Return a one page PDF that holds only the recognized text."""
    area = page.rect.width * page.rect.height / 72**2
    dpi = min(DPI, int((MAX_PIXELS / area) ** 0.5))
    pixels = page.get_pixmap(dpi=dpi, alpha=False)
    layer = pymupdf.open(
        "pdf", pixels.pdfocr_tobytes(language="eng", tessdata=str(DATA))
    )
    # Tesseract adds its own picture of the page. Keep the original instead.
    sheet = layer[0]
    for xref in sheet.get_contents():
        layer.update_stream(xref, layer.xref_stream(xref).replace(b"/I0 Do", b""))
    kind, value = layer.xref_get_key(sheet.xref, "Resources")
    if kind == "xref":
        layer.xref_set_key(int(value.split()[0]), "XObject", "null")
    else:
        layer.xref_set_key(sheet.xref, "Resources/XObject", "null")
    return layer


def run(paths, out, options, progress, limits, warn):
    used = set()

    def work(path):
        index = paths.index(path)
        with open_pdf(path, limits) as doc:
            targets = [p.number for p in doc if scanned(p)]
            if not targets:
                raise BadInput("Every page already has selectable text, or is blank.")
            if signed(doc) and options["output"] == "pdf":
                warn(
                    f"{original(path)} has a digital signature. It is no longer valid in the copy."
                )
            for i, n in enumerate(targets):
                page = doc[n]
                with recognize(page) as layer:
                    if layer[0].get_text().strip():
                        page.show_pdf_page(
                            page.rect * page.derotation_matrix,
                            layer,
                            0,
                            rotate=page.rotation,
                        )
                progress(95 * (index + (i + 1) / len(targets)) / len(paths))
            pages = [page.get_text().strip() for page in doc]
            if not any(pages[n] for n in targets):
                raise BadInput(
                    "No text was recognized. Use a sharp scan of printed English, turned upright with Organize PDF."
                )
            stem = PurePath(original(path)).stem
            if options["output"] == "text":
                name = unique(stem + ".txt", used)
                (out / name).write_text(
                    "\n".join(
                        f"--- Page {n} ---\n{text}\n" for n, text in enumerate(pages, 1)
                    ),
                    encoding="utf-8",
                    newline="\n",
                )
            else:
                name = unique(stem + "-searchable.pdf", used)
                save(doc, out / name)
        return [name]

    return each(paths, progress, warn, work)
