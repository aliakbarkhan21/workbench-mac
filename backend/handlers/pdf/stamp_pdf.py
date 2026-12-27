from .common import edit, page_list
from .marks import artwork, documents
from .overlay import MM, corner


def run(paths, out, options, progress, limits, warn):
    pdfs, images = documents(paths)
    art = artwork(options, images, limits)

    def change(doc, _):
        for n in page_list(options["pages"], doc.page_count):
            page = doc[n]
            width = page.rect.width * options["width"] / 100
            height = min(width * art.ratio, page.rect.height * 0.9)
            box = corner(
                page,
                height / art.ratio,
                height,
                options["position"],
                options["margin"] * MM,
            )
            art.place(page, box)

    return edit("-stamped", change)(pdfs, out, options, progress, limits, warn)
