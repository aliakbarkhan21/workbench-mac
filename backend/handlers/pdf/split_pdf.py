from pathlib import PurePath

import pymupdf

from backend.handlers.files.common import original
from backend.jobs.errors import BadInput

from .common import open_pdf, page_list, save


def groups(options, count):
    if options["mode"] == "every":
        size = options["size"]
        return [list(range(i, min(i + size, count))) for i in range(0, count, size)]
    if options["mode"] == "odd-even":
        return [g for g in (page_list("odd", count), page_list("even", count)) if g]
    parts = [p for p in options["ranges"].split(";") if p.strip()]
    if not parts:
        raise BadInput("Enter the pages for each file, such as 1-3; 4-8.")
    return [page_list(p, count) for p in parts]


def run(paths, out, options, progress, limits, warn):
    stem = PurePath(original(paths[0])).stem
    names = []
    with open_pdf(paths[0], limits) as doc:
        found = groups(options, doc.page_count)
        width = len(str(len(found)))
        for i, pages in enumerate(found, 1):
            with pymupdf.open() as part:
                for k, n in enumerate(pages, 1):
                    # Keep shared fonts and pictures once until the last page is in.
                    part.insert_pdf(doc, from_page=n, to_page=n, final=k == len(pages))
                name = f"{stem}-{i:0{width}}.pdf"
                save(part, out / name)
            names.append(name)
            progress(85 * i / len(found))
    return names
