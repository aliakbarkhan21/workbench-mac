"""Remove content for good, then search the saved file to prove that it is gone."""

import re
from contextlib import contextmanager
from pathlib import PurePath

import pikepdf
import pymupdf

from backend.handlers.files.common import original, plural, report, unique
from backend.jobs.errors import BadInput

from .common import each, open_pdf, page_list, save

EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
DIGITS = re.compile(r"\+?\(?\d[\d \t().-]{6,}\d")
# Read text outside the visible area too, and both what is drawn and what a reader copies.
READING = pymupdf.TEXT_PRESERVE_WHITESPACE | pymupdf.TEXT_DEHYPHENATE
FLAGS = (READING, READING | pymupdf.TEXT_IGNORE_ACTUALTEXT)
# How far past the page edges to look, in points.
MARGIN = 2000
COMMENTS = (
    pymupdf.PDF_ANNOT_TEXT,
    pymupdf.PDF_ANNOT_POPUP,
    pymupdf.PDF_ANNOT_FILE_ATTACHMENT,
)
COLUMNS = [{"label": "File"}, {"label": "Page"}, {"label": "Areas removed"}]


def luhn(digits):
    odd = [int(d) for d in digits[-1::-2]]
    even = [sum(divmod(2 * int(d), 10)) for d in digits[-2::-2]]
    return (sum(odd) + sum(even)) % 10 == 0


def matches(text, options):
    if options["emails"]:
        yield from EMAIL.findall(text)
    for found in DIGITS.findall(text):
        digits = re.sub(r"\D", "", found)
        if (
            options["cards"]
            and 13 <= len(digits) <= 19
            and luhn(digits)
            or options["phones"]
            and (
                10 <= len(digits) <= 13
                or found.startswith("+")
                and 8 <= len(digits) <= 15
            )
        ):
            yield found.strip()


def expose(doc):
    """Bring everything a PDF can hide into the page, or drop it."""
    catalog = doc.pdf_catalog()
    hidden = doc.xref_get_key(catalog, "OCProperties")[0] != "null"
    for page in doc:
        for annot in list(page.annots() or []):
            if annot.type[0] in COMMENTS:
                page.delete_annot(annot)
    # Form values and other notes become page text, so the search below finds them.
    doc.bake()
    for key in (
        "OCProperties",
        "StructTreeRoot",
        "MarkInfo",
        "PieceInfo",
        "AcroForm",
        "Names",
        "Dests",
        "OpenAction",
        "AA",
        "PageLabels",
        "Threads",
        "Collection",
    ):
        doc.xref_set_key(catalog, key, "null")
    for page in doc:
        for key in ("PieceInfo", "AA", "Metadata", "Thumb", "B"):
            doc.xref_set_key(page.xref, key, "null")
    return hidden


def strings(o, depth=0):
    if isinstance(o, pikepdf.String):
        yield bytes(o)
        yield str(o).encode()
    elif depth < 30 and isinstance(o, pikepdf.Array):
        for item in o:
            if not getattr(item, "is_indirect", False):
                yield from strings(item, depth + 1)
    elif depth < 30 and isinstance(o, (pikepdf.Dictionary, pikepdf.Stream)):
        for key in o.keys():  # noqa: SIM118 - PDF objects are not dicts
            item = o.get(key)
            if not getattr(item, "is_indirect", False):
                yield from strings(item, depth + 1)


@contextmanager
def uncropped(page):
    """Reach text outside the visible page, which search would otherwise ignore."""
    media, crop = page.mediabox, page.cropbox
    page.set_mediabox(media + (-MARGIN, -MARGIN, MARGIN, MARGIN))
    yield
    page.set_mediabox(media)
    if crop != media:
        page.set_cropbox(crop)


def slice_of(quad, top, bottom):
    """A band across a line of text, whichever way the line runs."""
    left, right = quad.ll - quad.ul, quad.lr - quad.ur
    return pymupdf.Quad(
        quad.ul + left * top,
        quad.ur + right * top,
        quad.ul + left * bottom,
        quad.ur + right * bottom,
    ).rect


def erase(page, quads, text, graphics):
    """Delete text, drawings and picture pixels under the marks, then paint them black."""
    # Lines often overlap. A thin band through the middle touches only its own letters.
    for quad in quads if text else ():
        page.add_redact_annot(slice_of(quad, 0.4, 0.6), fill=False, cross_out=False)
    if text:
        page.apply_redactions(
            images=pymupdf.PDF_REDACT_IMAGE_NONE,
            graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
            text=pymupdf.PDF_REDACT_TEXT_REMOVE,
        )
    # Scanned letters can reach past the box around their recognized word.
    pictures = [pymupdf.Rect(i["bbox"]) for i in page.get_image_info()]
    for quad in quads:
        box = quad.rect
        if text:
            scanned = any(box.intersects(p) for p in pictures)
            box = slice_of(quad, *((-0.2, 1.2) if scanned else (0.08, 0.96)))
        page.add_redact_annot(box, fill=(0, 0, 0), cross_out=False)
    page.apply_redactions(
        images=pymupdf.PDF_REDACT_IMAGE_PIXELS,
        graphics=graphics,
        text=pymupdf.PDF_REDACT_TEXT_NONE if text else pymupdf.PDF_REDACT_TEXT_REMOVE,
    )


def verify(path, terms):
    """Fail instead of handing over a file that still contains a term."""
    failure = BadInput(
        "Some of this text could not be removed completely, so no file was made. Export the pages with PDF to Images and share those."
    )
    with pymupdf.open(path) as doc:
        for page in doc:
            with uncropped(page):
                left = any(page.search_for(t, flags=f) for t in terms for f in FLAGS)
            if left:
                raise failure
    needles = set()
    for term in terms:
        # Very short words also turn up by chance inside unrelated data.
        if len(term) >= 4:
            low = term.lower()
            needles |= {low.encode(), low.encode("utf-16-be")}
    if not needles:
        return
    with pikepdf.open(path) as doc:
        for o in doc.objects:
            found = list(strings(o))
            if isinstance(o, pikepdf.Stream) and not (
                o.get("/Subtype") == "/Image" or "/Length1" in o or "/Length3" in o
            ):
                try:
                    found.append(o.read_bytes())
                except pikepdf.PdfError:
                    pass
            for data in found:
                data = data.lower()
                if any(n in data for n in needles):
                    raise failure


def areas(page, terms):
    rects = []
    for term in terms:
        for flags in FLAGS:
            rects += page.search_for(term, flags=flags, quads=True)
    unique_rects = []
    for r in rects:
        if not any(
            all(abs(a - b) < 0.5 for a, b in zip(r.rect, u.rect)) for u in unique_rects
        ):
            unique_rects.append(r)
    return unique_rects


def run(paths, out, options, progress, limits, warn):
    used = set()
    rows = []
    by_area = options["mode"] == "area"
    typed = [t.strip() for t in options["terms"].split(";") if t.strip()]
    if by_area:
        if options["left"] >= options["right"] or options["top"] >= options["bottom"]:
            raise BadInput("Left must be less than Right, and Top less than Bottom.")
    elif not typed and not any(options[k] for k in ("emails", "phones", "cards")):
        raise BadInput("Enter the text to remove, or choose a type of information.")

    def work(path):
        name = unique(PurePath(original(path)).stem + "-redacted.pdf", used)
        with open_pdf(path, limits) as doc:
            chosen = set(page_list(options["pages"], doc.page_count))
            if expose(doc):
                warn(f"{original(path)}: hidden layers are visible in the copy.")
            terms = []
            if not by_area:
                terms = list(typed)
                for page in doc:
                    with uncropped(page):
                        for flags in FLAGS:
                            terms += matches(page.get_text(flags=flags), options)
                # Longest first, so a word inside a longer match is not cut in two.
                terms = sorted(set(terms), key=len, reverse=True)
            count = 0
            found = []
            pictures = 0
            for page in doc:
                if by_area:
                    if page.number not in chosen:
                        continue
                    r = page.rect
                    boxes = [
                        pymupdf.Rect(
                            r.width * options["left"] / 100,
                            r.height * options["top"] / 100,
                            r.width * options["right"] / 100,
                            r.height * options["bottom"] / 100,
                        )
                        * page.derotation_matrix
                    ]
                    erase(
                        page,
                        [b.quad for b in boxes],
                        False,
                        pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_TOUCHED,
                    )
                else:
                    with uncropped(page):
                        boxes = areas(page, terms)
                        if boxes:
                            erase(
                                page,
                                boxes,
                                True,
                                pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED,
                            )
                        elif page.get_images() and not page.get_text().strip():
                            pictures += 1
                    if not boxes:
                        continue
                count += len(boxes)
                found.append((original(path), page.number + 1, len(boxes)))
            if not count:
                raise BadInput(
                    "None of this text was found. Scanned pages need OCR PDF first."
                )
            if pictures:
                warn(
                    f"{original(path)}: {plural(pictures, 'page')} without selectable text could not be searched. Run OCR PDF first."
                )
            doc.set_toc([])
            doc.scrub(hidden_text=False, redactions=False, reset_fields=False)
            doc.set_metadata({})
            save(doc, out / name, garbage=4, clean=True)
        try:
            verify(out / name, terms)
        except BadInput:
            (out / name).unlink()
            raise
        rows.extend(found)
        return [name]

    names = each(paths, progress, warn, work)
    total = sum(r[2] for r in rows)
    report(
        out,
        f"{plural(total, 'area')} removed. Metadata, bookmarks, links, comments and attachments were removed too.",
        COLUMNS,
        rows,
    )
    return names
