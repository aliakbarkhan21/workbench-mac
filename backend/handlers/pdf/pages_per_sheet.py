from pathlib import PurePath

import pymupdf

from backend.handlers.files.common import original, unique

from .common import each, open_pdf, page_list, save

PAPER = {"a4": (595, 842), "letter": (612, 792)}
GRID = {"2": (1, 2), "4": (2, 2), "6": (2, 3), "9": (3, 3)}
MM = 72 / 25.4


def run(paths, out, options, progress, limits, warn):
    used = set()

    def work(path):
        with open_pdf(path, limits) as doc, pymupdf.open() as dest:
            # Comments and form fields sit above the page. Draw them into it.
            doc.bake()
            pages = page_list(options["pages"], doc.page_count)
            across, down = GRID[options["count"]]
            first = doc[pages[0]].rect
            wide = first.width > first.height
            width, height = PAPER[options["paper"]]
            # Two or six upright pages fit best on a sheet turned sideways.
            if across != down:
                if wide:
                    across, down = min(across, down), max(across, down)
                else:
                    across, down = max(across, down), min(across, down)
                    width, height = height, width
            elif wide:
                width, height = height, width
            edge = options["margin"] * MM
            gap = edge / 2
            w = (width - 2 * edge - gap * (across - 1)) / across
            h = (height - 2 * edge - gap * (down - 1)) / down
            for i, n in enumerate(pages):
                slot = i % (across * down)
                if not slot:
                    sheet = dest.new_page(width=width, height=height)
                x = edge + (slot % across) * (w + gap)
                y = edge + (slot // across) * (h + gap)
                source = doc[n]
                scale = min(w / source.rect.width, h / source.rect.height)
                pw, ph = source.rect.width * scale, source.rect.height * scale
                x, y = x + (w - pw) / 2, y + (h - ph) / 2
                box = pymupdf.Rect(x, y, x + pw, y + ph)
                if source.get_contents():
                    turn = source.rotation
                    source.set_rotation(0)
                    sheet.show_pdf_page(box, doc, n, rotate=-turn)
                if options["border"]:
                    sheet.draw_rect(box, color=(0.6, 0.6, 0.6), width=0.5)
            name = unique(
                f"{PurePath(original(path)).stem}-{options['count']}-up.pdf", used
            )
            save(dest, out / name)
        return [name]

    return each(paths, progress, warn, work)
