from pathlib import PurePath

from backend.handlers.files.common import original, unique
from backend.jobs.errors import BadInput

from .common import each, open_pdf, page_list


def run(paths, out, options, progress, limits, warn):
    used = set()

    def work(path):
        with open_pdf(path, limits) as doc:
            parts = []
            empty = 0
            pages = page_list(options["pages"], doc.page_count)
            for n in pages:
                text = doc[n].get_text(sort=options["order"] == "position").strip()
                empty += not text
                parts.append(
                    f"--- Page {n + 1} ---\n{text}\n"
                    if options["marks"]
                    else text + "\n"
                )
        if empty == len(pages):
            raise BadInput("This PDF has no selectable text. Run OCR PDF on it first.")
        if empty:
            warn(
                f"{original(path)}: {empty:,} of {len(pages):,} pages had no text. Scanned pages need OCR PDF first."
            )
        name = unique(PurePath(original(path)).stem + ".txt", used)
        (out / name).write_text("\n".join(parts), encoding="utf-8", newline="\n")
        return [name]

    return each(paths, progress, warn, work)
