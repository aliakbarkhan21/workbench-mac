import pymupdf

from .common import color, edit, page_list
from .overlay import MM, corner

STYLES = {
    "number": "{n}",
    "page": "Page {n}",
    "total": "{n} / {total}",
    "page-total": "Page {n} of {total}",
}


def change(doc, options):
    pages = sorted(set(page_list(options["pages"], doc.page_count)))
    last = options["start"] + len(pages) - 1
    size = options["size"]
    for i, n in enumerate(pages):
        text = STYLES[options["style"]].format(n=options["start"] + i, total=last)
        page = doc[n]
        width = pymupdf.get_text_length(text, "helv", size)
        # Digits and capitals are about 0.72 of the text size.
        box = corner(
            page, width, size * 0.72, options["position"], options["margin"] * MM
        )
        page.insert_text(
            box.bl * page.derotation_matrix,
            text,
            fontname="helv",
            fontsize=size,
            color=color(options["color"]),
            rotate=page.rotation,
        )


run = edit("-numbered", change)
