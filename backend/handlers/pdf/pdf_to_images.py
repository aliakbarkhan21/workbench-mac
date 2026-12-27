from pathlib import PurePath

from backend.handlers.files.common import original, unique
from backend.jobs.errors import BadInput

from .common import each, open_pdf, page_list

MAX_FILES = 500


def run(paths, out, options, progress, limits, warn):
    used = set()
    total = 0

    def work(path):
        nonlocal total
        names = []
        with open_pdf(path, limits) as doc:
            pages = list(dict.fromkeys(page_list(options["pages"], doc.page_count)))
            total += len(pages)
            if total > MAX_FILES:
                raise BadInput(
                    f"Export up to {MAX_FILES} pages at a time. Enter a page range."
                )
            stem = PurePath(original(path)).stem
            digits = len(str(doc.page_count))
            extension = "png" if options["format"] == "png" else "jpg"
            for i, n in enumerate(pages):
                page = doc[n]
                scale = options["dpi"] / 72
                if page.rect.width * page.rect.height * scale**2 > limits["pixels"]:
                    raise BadInput(
                        f"Page {n + 1} is too large at {options['dpi']} dpi. Choose a lower resolution."
                    )
                name = unique(f"{stem}-{n + 1:0{digits}}.{extension}", used)
                page.get_pixmap(dpi=options["dpi"], alpha=False).save(
                    out / name, jpg_quality=options["quality"]
                )
                names.append(name)
                if len(paths) == 1:
                    progress(85 * (i + 1) / len(pages))
        return names

    return each(paths, progress, warn, work)
