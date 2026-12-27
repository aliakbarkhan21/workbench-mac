"""Draw text or a picture on a page the way the reader sees it, whatever its rotation."""

from html import escape
from io import BytesIO

import pymupdf

from backend.handlers.images.pipeline import load, message, setup
from backend.jobs.errors import BadInput

POINTS = 40
MM = 72 / 25.4


class Art:
    def __init__(self, doc, clip):
        self.doc = doc
        self.clip = pymupdf.Rect(clip)

    @property
    def ratio(self):
        return self.clip.height / self.clip.width

    def place(self, page, box, angle=0):
        page.show_pdf_page(
            pymupdf.Rect(box) * page.derotation_matrix,
            self.doc,
            0,
            clip=self.clip,
            rotate=page.rotation + angle,
        )


def lettering(text, color, opacity=100, bold=False):
    """Set one line of text in any script on its own small page."""
    doc = pymupdf.open()
    page = doc.new_page(width=14000, height=POINTS * 3)
    page.insert_htmlbox(
        page.rect,
        f"<p>{escape(text)}</p>",
        css=f"p{{margin:0;white-space:nowrap;font-family:sans-serif;font-size:{POINTS}px;"
        f"color:{color};font-weight:{'bold' if bold else 'normal'}}}",
        opacity=opacity / 100,
    )
    box = pymupdf.Rect()
    for _, rect in page.get_bboxlog():
        box |= pymupdf.Rect(rect)
    if box.is_empty:
        raise BadInput("This text can't be drawn. Use other characters.")
    return Art(doc, box)


def picture(path, limits, opacity=100):
    setup(limits)
    try:
        with load(path, limits) as source:
            image = source.convert("RGBA")
    except Exception as exc:
        raise BadInput(message(exc, limits)) from exc
    image.thumbnail((3000, 3000))
    if opacity < 100:
        image.putalpha(image.getchannel("A").point(lambda v: v * opacity / 100))
    data = BytesIO()
    image.save(data, "PNG")
    doc = pymupdf.open()
    page = doc.new_page(width=image.width, height=image.height)
    page.insert_image(page.rect, stream=data.getvalue())
    return Art(doc, page.rect)


def corner(page, width, height, position, margin):
    """Place a box by name, such as "bottom right", on the visible page."""
    w, h = page.rect.width, page.rect.height

    def offset(space, near, far):
        return (
            margin
            if near in position
            else space - margin
            if far in position
            else space / 2
        )

    x = offset(w - width, "left", "right")
    y = offset(h - height, "top", "bottom")
    return pymupdf.Rect(x, y, x + width, y + height)
