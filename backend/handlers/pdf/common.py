"""Shared PDF reading, saving and page selection."""

import re
from contextlib import contextmanager
from pathlib import PurePath

import pymupdf

from backend.handlers.files.common import original, unique
from backend.jobs.errors import BadInput

pymupdf.TOOLS.mupdf_display_errors(False)
pymupdf.TOOLS.mupdf_display_warnings(False)


def is_pdf(path):
    with path.open("rb") as f:
        return b"%PDF-" in f.read(1024)


@contextmanager
def open_pdf(path, limits):
    if not is_pdf(path):
        raise BadInput("This is not a PDF.")
    try:
        doc = pymupdf.open(path, filetype="pdf")
    except Exception as exc:
        raise BadInput("This PDF is damaged. Download or copy it again.") from exc
    with doc:
        if doc.needs_pass or doc.metadata.get("encryption"):
            raise BadInput("This PDF is protected. Unlock it with PDF Password first.")
        if not doc.page_count:
            raise BadInput("This PDF is damaged or has no pages.")
        if doc.page_count > limits["pages"]:
            raise BadInput(
                f"This PDF has {doc.page_count:,} pages. The limit is {limits['pages']:,}."
            )
        yield doc


def save(doc, target, **options):
    # Merging identical objects as well (3 and up) takes minutes on very long files.
    doc.save(target, **({"garbage": 2, "deflate": True, "use_objstms": 1} | options))


def page_list(text, count):
    """Turn "1-3, 8-, odd" into page indexes, in the order written."""
    text = text.strip().lower()
    if text in ("", "all"):
        return list(range(count))
    pages = []

    def number(value, default):
        if not value:
            return default
        n = count if value == "last" else int(value)
        if not 1 <= n <= count:
            raise BadInput(
                f"Page {n} doesn't exist. This PDF has {count:,} page{'s' if count > 1 else ''}."
            )
        return n

    for part in (p.strip() for p in text.split(",")):
        if part in ("odd", "even"):
            pages += range(part == "even", count, 2)
            continue
        found = re.fullmatch(r"(\d{1,6}|last)?\s*(-)?\s*(\d{1,6}|last)?", part)
        if not part or part == "-" or not found:
            raise BadInput("Write pages like 1-3, 5, 8-, odd, even or last.")
        first, dash, last = found.groups()
        start = number(first, 1)
        end = number(last, count) if dash else start
        step = 1 if end >= start else -1
        pages += [n - 1 for n in range(start, end + step, step)]
    return pages


def color(value):
    return tuple(int(value[i : i + 2], 16) / 255 for i in (1, 3, 5))


def signed(doc):
    return (doc.get_sigflags() or 0) > 0


def each(paths, progress, warn, work):
    """Run work on every PDF. One bad file in a batch is skipped, not fatal."""
    names = []
    for i, path in enumerate(paths):
        try:
            names += work(path)
        except BadInput as exc:
            if len(paths) == 1:
                raise
            warn(f"Skipped {original(path)}. {exc}")
        progress(95 * (i + 1) / len(paths))
    if not names:
        raise BadInput("No PDF could be processed. Review the skipped files.")
    return names


def edit(suffix, change, **saving):
    """Build a handler that changes each PDF and saves a copy."""

    def run(paths, out, options, progress, limits, warn):
        used = set()

        def work(path):
            with open_pdf(path, limits) as doc:
                if signed(doc):
                    warn(
                        f"{original(path)} has a digital signature. It is no longer valid in the copy."
                    )
                change(doc, options)
                name = unique(PurePath(original(path)).stem + suffix + ".pdf", used)
                save(doc, out / name, **saving)
            return [name]

        return each(paths, progress, warn, work)

    return run
