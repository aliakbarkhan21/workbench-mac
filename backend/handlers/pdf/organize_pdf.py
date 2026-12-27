import base64
import time

from backend.jobs.errors import BadInput

from .common import edit, open_pdf

SIDE = 260
# Rendering stops after this long. Later pages show their number only.
BUDGET = 25
MAX_PAGES = 1000


def browse(path, name, limits):
    with open_pdf(path, limits | {"pages": MAX_PAGES}) as doc:
        deadline = time.monotonic() + BUDGET
        pages = []
        for page in doc:
            image = ""
            if time.monotonic() < deadline:
                zoom = SIDE / max(page.rect.width, page.rect.height)
                pixels = page.get_pixmap(matrix=(zoom, 0, 0, zoom, 0, 0), alpha=False)
                image = "data:image/jpeg;base64," + base64.b64encode(
                    pixels.tobytes("jpeg", jpg_quality=70)
                ).decode("ascii")
            pages.append(
                {
                    "image": image,
                    "width": round(page.rect.width),
                    "height": round(page.rect.height),
                }
            )
        count = len(pages)
        note = f"{count:,} page{'' if count == 1 else 's'} in this PDF."
        return {"note": note, "columns": [], "rows": [], "pages": pages}


def change(doc, options):
    if not options["pages"]:
        return
    chosen = []
    for item in options["pages"].split(","):
        number, _, turn = item.partition("r")
        if not 1 <= int(number) <= doc.page_count:
            raise BadInput(f"Page {int(number)} doesn't exist in this PDF.")
        chosen.append((int(number) - 1, int(turn or 0)))
    turns = [doc[n].rotation + turn for n, turn in chosen]
    if len({n for n, _ in chosen}) < len(chosen):
        # Repeated pages need their own copy, or turning one would turn both.
        seen = set()
        order = []
        for n, _ in chosen:
            if n in seen:
                doc.fullcopy_page(n)
                order.append(doc.page_count - 1)
            else:
                order.append(n)
            seen.add(n)
    else:
        order = [n for n, _ in chosen]
    doc.select(order)
    for page, turn in zip(doc, turns):
        page.set_rotation(turn % 360)


run = edit("-organized", change, garbage=4)
