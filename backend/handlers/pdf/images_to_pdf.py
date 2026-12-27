from io import BytesIO

import pymupdf

from backend.handlers.files.common import original
from backend.handlers.images.pipeline import load, message, setup
from backend.jobs.errors import BadInput

from .common import save

PAPER = {"a4": (595, 842), "letter": (612, 792)}
MM = 72 / 25.4


def run(paths, out, options, progress, limits, warn):
    setup(limits)
    edge = options["margin"] * MM
    with pymupdf.open() as doc:
        for i, path in enumerate(paths):
            try:
                with load(path, limits) as image:
                    icc = {"icc_profile": image.info.get("icc_profile")}
                    data = BytesIO()
                    if image.has_transparency_data:
                        image.save(data, "PNG", **icc)
                    else:
                        image.save(data, "JPEG", quality=95, subsampling=0, **icc)
                    w, h = image.size
            except Exception as exc:
                reason = f"{original(path)}: {message(exc, limits)}"
                if len(paths) == 1:
                    raise BadInput(reason) from exc
                warn("Skipped " + reason)
                continue
            if options["paper"] == "fit":
                # Print at 150 dpi, within the largest page a PDF allows.
                scale = min(0.48, (14000 - 2 * edge) / max(w, h))
                width, height = w * scale + 2 * edge, h * scale + 2 * edge
            else:
                width, height = PAPER[options["paper"]]
                if w > h:
                    width, height = height, width
            page = doc.new_page(width=width, height=height)
            page.insert_image(
                (edge, edge, width - edge, height - edge), stream=data.getvalue()
            )
            progress(90 * (i + 1) / len(paths))
        if not doc.page_count:
            raise BadInput("No pictures could be read. Review the skipped files.")
        save(doc, out / "images.pdf")
    return ["images.pdf"]
