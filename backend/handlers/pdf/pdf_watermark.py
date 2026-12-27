import pymupdf

from .common import edit, page_list
from .marks import artwork, documents


def change(art, options):
    def apply(doc, _):
        for n in page_list(options["pages"], doc.page_count):
            page = doc[n]
            w, h = page.rect.width, page.rect.height
            side = min(w, h) * options["scale"] / 100
            if options["angle"] == "diagonal":
                # A square holds the mark at 45 degrees.
                box = pymupdf.Rect(-side / 2, -side / 2, side / 2, side / 2)
                angle = 45
            else:
                height = min(side * art.ratio, 0.9 * h)
                width = height / art.ratio
                box = pymupdf.Rect(-width / 2, -height / 2, width / 2, height / 2)
                angle = 0
            art.place(page, box + (w / 2, h / 2, w / 2, h / 2), angle)

    return apply


def run(paths, out, options, progress, limits, warn):
    pdfs, images = documents(paths)
    art = artwork(options, images, limits, bold=True)
    return edit("-watermarked", change(art, options))(
        pdfs, out, options, progress, limits, warn
    )
