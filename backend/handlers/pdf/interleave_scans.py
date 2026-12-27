import pymupdf

from backend.handlers.files.common import plural
from backend.jobs.errors import BadInput

from .common import open_pdf, save


def run(paths, out, options, progress, limits, warn):
    if len(paths) != 2:
        raise BadInput("Add exactly two PDFs: the fronts, then the backs.")
    with (
        open_pdf(paths[0], limits) as fronts,
        open_pdf(paths[1], limits) as backs,
        pymupdf.open() as dest,
    ):
        a, b = fronts.page_count, backs.page_count
        if a != b:
            warn(
                f"The first file has {plural(a, 'page')} and the second has {plural(b, 'page')}. Extra pages are at the end."
            )
        order = list(range(b))
        if options["reverse"]:
            order.reverse()
        for i in range(max(a, b)):
            for doc, pages in ((fronts, range(a)), (backs, order)):
                if i < len(pages):
                    dest.insert_pdf(
                        doc, from_page=pages[i], to_page=pages[i], final=False
                    )
            progress(90 * (i + 1) / max(a, b))
        save(dest, out / "interleaved.pdf")
    return ["interleaved.pdf"]
