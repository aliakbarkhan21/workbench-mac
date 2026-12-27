# ruff: noqa: F811
import json
import re
from io import BytesIO
from zipfile import ZipFile

import pikepdf
import pymupdf
import pytest
from PIL import Image, ImageChops, ImageStat
from test_file_tools import table
from test_files import F, client, complete, result  # noqa: F401

from backend.core.registry import tools

LETTER = (612, 792)


def submit(c, key, files, **options):
    """Like the browser: defaults for every field, and an empty string for secrets."""
    props = tools[key]["options"]["properties"]
    values = {k: v.get("default", "") for k, v in props.items()} | options
    return c.post(
        "/api/jobs",
        data={
            "data": json.dumps(
                {"tool": key, "options": values, "items": [{} for _ in files]}
            )
        },
        files={f"file{i}": (f.name, f.read_bytes()) for i, f in enumerate(files)},
    )


def run(c, key, files, **options):
    return complete(c, submit(c, key, files, **options))


def error(c, key, files, **options):
    j = run(c, key, files, **options)
    assert j["state"] == "error", j
    return j["error"]


def pdf(c, j, i=0):
    data = result(c, j, i).read()
    with pikepdf.open(BytesIO(data)) as check:
        assert not check.check_pdf_syntax()
    return pymupdf.open("pdf", data)


def words(doc):
    return [page.get_text().split() for page in doc]


def flat(doc):
    return [w for page in words(doc) for w in page]


def make(path, labels, size=LETTER, rotate=0):
    doc = pymupdf.open()
    for label in labels:
        page = doc.new_page(width=size[0], height=size[1])
        page.insert_text((72, 100), str(label), fontsize=24)
        page.set_rotation(rotate)
    doc.save(path)
    return path


def everything(data):
    """Every decoded stream and string in a PDF, for proving that content is gone."""
    found = []
    with pikepdf.open(BytesIO(data)) as doc:

        def walk(o, depth=0):
            if isinstance(o, pikepdf.String):
                found.append(bytes(o))
                found.append(str(o).encode())
            elif isinstance(o, pikepdf.Array) and depth < 20:
                for x in o:
                    walk(x, depth + 1)
            elif isinstance(o, (pikepdf.Dictionary, pikepdf.Stream)) and depth < 20:
                if isinstance(o, pikepdf.Stream):
                    try:
                        found.append(o.read_bytes())
                    except pikepdf.PdfError:
                        found.append(o.read_raw_bytes())
                for k in o.keys():  # noqa: SIM118 - PDF objects are not dicts
                    if k not in ("/Parent", "/P"):
                        value = o.get(k)
                        if not getattr(value, "is_indirect", False):
                            walk(value, depth + 1)

        for o in doc.objects:
            walk(o)
    return b"\n".join(found)


def ink(page, box):
    """Share of dark pixels inside a box given as fractions of the visible page."""
    pix = page.get_pixmap(dpi=72, alpha=False)
    im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples).convert("L")
    x0, y0, x1, y1 = box
    im = im.crop((x0 * im.width, y0 * im.height, x1 * im.width, y1 * im.height))
    return sum(im.histogram()[:160]) / (im.width * im.height)


CORNER = (0.6, 0.8, 1, 1)


def signature(path):
    im = Image.new("RGBA", (400, 160))
    im.paste((0, 0, 60, 255), (40, 60, 360, 100))
    im.save(path)
    return path


# Shared behaviour

SINGLE = [
    ("organize-pdf", {}),
    ("split-pdf", {}),
    ("compress-pdf", {}),
    ("pdf-to-images", {}),
    ("pages-per-sheet", {}),
    ("pdf-watermark", {"text": "Draft"}),
    ("page-numbers", {}),
    ("stamp-pdf", {"text": "Paid"}),
    ("extract-pdf-text", {}),
    ("extract-pdf-images", {}),
    ("ocr-pdf", {}),
    ("redact-pdf", {"terms": "a"}),
    ("fill-pdf-form", {}),
]


@pytest.mark.parametrize("tool,options", SINGLE)
def test_bad_pdfs_give_readable_errors(client, tmp_path, tool, options):
    junk = tmp_path / "junk.pdf"
    junk.write_bytes(b"%PDF-1.4 junk")
    assert "damaged" in error(client, tool, [junk], **options)
    locked = tmp_path / "locked.pdf"
    with pikepdf.open(F / "first.pdf") as doc:
        doc.save(locked, encryption=pikepdf.Encryption(owner="o", user="u"))
    assert "PDF Password" in error(client, tool, [locked], **options)


def test_page_lists():
    from backend.handlers.pdf.common import page_list
    from backend.jobs.errors import BadInput

    assert page_list("", 3) == [0, 1, 2]
    assert page_list("2-3, 1", 3) == [1, 2, 0]
    assert page_list("2-", 4) == [1, 2, 3]
    assert page_list("-2, last", 4) == [0, 1, 3]
    assert page_list("odd", 5) == [0, 2, 4]
    assert page_list("EVEN", 5) == [1, 3]
    assert page_list("3-1", 3) == [2, 1, 0]
    for bad in ("9", "0", "1-9", "x", "1,,2"):
        with pytest.raises(BadInput):
            page_list(bad, 3)


def test_signed_documents_warn(client, tmp_path):
    path = tmp_path / "signed.pdf"
    with pikepdf.open(F / "first.pdf") as doc:
        doc.Root.AcroForm = pikepdf.Dictionary(Fields=pikepdf.Array(), SigFlags=3)
        doc.save(path)
    j = run(client, "page-numbers", [path])
    assert "signature" in j["warnings"][0]


# Page tools


def test_organize_preview_and_result(client, tmp_path):
    path = make(tmp_path / "doc.pdf", ["alpha", "bravo", "charlie", "delta"])
    data = client.post(
        "/api/preview/organize-pdf", files={"file": (path.name, path.read_bytes())}
    ).json()
    assert len(data["pages"]) == 4
    assert data["pages"][0]["image"].startswith("data:image/jpeg;base64,")
    assert data["pages"][0]["width"] == 612
    j = run(client, "organize-pdf", [path], pages="4,1r90,3")
    doc = pdf(client, j)
    assert words(doc) == [["delta"], ["alpha"], ["charlie"]]
    assert [p.rotation for p in doc] == [0, 90, 0]
    # A deleted page must not stay hidden in the file.
    raw = result(client, j).read()
    with pikepdf.open(BytesIO(raw)) as check:
        assert (
            sum(
                o.get("/Type") == "/Page"
                for o in check.objects
                if isinstance(o, pikepdf.Dictionary)
            )
            == 3
        )
    assert "Page 9" in error(client, "organize-pdf", [path], pages="9")
    assert (
        words(pdf(client, run(client, "organize-pdf", [path], pages="2,2")))
        == [["bravo"]] * 2
    )


def test_organize_adds_to_existing_rotation(client, tmp_path):
    path = make(tmp_path / "r.pdf", ["a"], rotate=270)
    assert (
        pdf(client, run(client, "organize-pdf", [path], pages="1r180"))[0].rotation
        == 90
    )


@pytest.mark.parametrize(
    "options,expected",
    [
        ({"mode": "every", "size": 2}, [["1", "2"], ["3", "4"], ["5"]]),
        ({"mode": "ranges", "ranges": "1-3; 5, 1"}, [["1", "2", "3"], ["5", "1"]]),
        ({"mode": "odd-even"}, [["1", "3", "5"], ["2", "4"]]),
    ],
)
def test_split(client, tmp_path, options, expected):
    path = make(tmp_path / "book.pdf", range(1, 6))
    j = run(client, "split-pdf", [path], **options)
    found = [flat(pdf(client, j, i)) for i in range(len(expected))]
    assert found == expected
    assert len(j["files"]) == len(expected) + 1
    assert b"BT" in everything(result(client, j, 0).read())


def test_split_leaves_no_other_pages_behind(client, tmp_path):
    path = make(tmp_path / "x.pdf", ["alpha", "bravo"])
    j = run(client, "split-pdf", [path], mode="every", size=1)
    assert (
        b"alpha".hex().encode() not in everything(result(client, j, 1).read()).lower()
    )
    assert words(pdf(client, j, 1)) == [["bravo"]]


def test_interleave(client, tmp_path):
    fronts = make(tmp_path / "f.pdf", [1, 3, 5])
    backs = make(tmp_path / "b.pdf", [6, 4, 2])
    j = run(client, "interleave-scans", [fronts, backs])
    assert flat(pdf(client, j)) == list("123456")
    k = run(
        client,
        "interleave-scans",
        [fronts, make(tmp_path / "c.pdf", [2])],
        reverse=False,
    )
    assert flat(pdf(client, k)) == list("1235")
    assert "3 pages" in k["warnings"][0] and "1 page" in k["warnings"][0]


@pytest.mark.parametrize("rotate", [0, 90, 180, 270])
def test_pages_per_sheet(client, tmp_path, rotate):
    path = make(
        tmp_path / "n.pdf", ["one", "two", "three", "four", "five"], rotate=rotate
    )
    j = run(client, "pages-per-sheet", [path], count="4")
    doc = pdf(client, j)
    assert words(doc)[1] == ["five"] and len(words(doc)[0]) == 4
    assert [round(x) for x in doc[0].rect.br] in ([595, 842], [842, 595])
    # Text must read in the direction it did on the source page.
    with pymupdf.open(path) as src:
        before = Image.frombytes("RGB", *shot(src[0]))
    line = doc[1].get_text("dict")["blocks"][0]["lines"][0]
    direction = tuple(round(x) for x in line["dir"])
    assert direction == {0: (1, 0), 90: (0, 1), 180: (-1, 0), 270: (0, -1)}[rotate]
    assert before.size


def shot(page):
    pix = page.get_pixmap(alpha=False)
    return (pix.width, pix.height), pix.samples


def test_pages_per_sheet_survives_blank_pages(client, tmp_path):
    doc = pymupdf.open()
    doc.new_page()
    doc.new_page().insert_text((72, 72), "after")
    doc.save(tmp_path / "blank.pdf")
    out = pdf(
        client, run(client, "pages-per-sheet", [tmp_path / "blank.pdf"], count="2")
    )
    assert words(out) == [["after"]]


# Converting


def test_images_to_pdf(client, tmp_path):
    from test_images import phone

    signature(tmp_path / "logo.png")
    files = [F / "sky.jpg", phone(tmp_path), tmp_path / "logo.png"]
    doc = pdf(client, run(client, "images-to-pdf", files, paper="a4", margin=10))
    assert len(doc) == 3
    assert doc[0].rect.width > doc[0].rect.height
    with Image.open(files[1]) as im:
        w, h = im.size
    # The phone photo is stored sideways and must come out upright.
    assert (doc[1].rect.width < doc[1].rect.height) == (w > h)
    fitted = pdf(
        client, run(client, "images-to-pdf", [F / "sky.jpg"], paper="fit", margin=0)
    )
    assert round(fitted[0].rect.width / fitted[0].rect.height, 2) == 1.6
    raw = result(client, run(client, "images-to-pdf", [files[1]])).read()
    assert b"Exif" not in raw
    skipped = run(client, "images-to-pdf", [F / "sky.jpg", F / "notes.txt"])
    assert "notes.txt" in skipped["warnings"][0] and len(pdf(client, skipped)) == 1


def test_pdf_to_images(client, tmp_path):
    path = make(tmp_path / "doc.pdf", ["a", "b", "c"])
    j = run(client, "pdf-to-images", [path], format="png", dpi=144, pages="1,3")
    assert j["files"][:2] == ["doc-1.png", "doc-3.png"]
    im = Image.open(result(client, j))
    assert im.size == (1224, 1584) and round(im.info["dpi"][0]) == 144
    k = run(client, "pdf-to-images", [path], format="jpeg", pages="2")
    assert Image.open(result(client, k)).format == "JPEG"


def test_extract_text(client, tmp_path):
    path = make(tmp_path / "doc.pdf", ["first page", "second page"])
    j = run(client, "extract-pdf-text", [path])
    text = result(client, j).read().decode()
    assert text.index("first page") < text.index("second page")
    assert "Page 2" in text
    blank = pymupdf.open()
    blank.new_page()
    blank.save(tmp_path / "blank.pdf")
    assert "OCR" in error(client, "extract-pdf-text", [tmp_path / "blank.pdf"])


def test_extract_images(client, tmp_path):
    doc = pymupdf.open()
    for _ in range(2):
        page = doc.new_page()
        page.insert_image((50, 50, 370, 250), stream=(F / "sky.jpg").read_bytes())
    logo = signature(tmp_path / "logo.png")
    page.insert_image((50, 400, 250, 480), filename=logo)
    doc.save(tmp_path / "pics.pdf")
    j = run(client, "extract-pdf-images", [tmp_path / "pics.pdf"])
    assert len(j["files"]) == 3
    by_type = {n.split(".")[-1]: i for i, n in enumerate(j["files"][:2])}
    # The original JPEG comes back byte for byte.
    assert result(client, j, by_type["jpg"]).read() == (F / "sky.jpg").read_bytes()
    im = Image.open(result(client, j, by_type["png"])).convert("RGBA")
    assert im.size == (400, 160) and im.getpixel((0, 0))[3] == 0
    assert im.getpixel((200, 80))[3] == 255
    assert "no pictures" in error(
        client, "extract-pdf-images", [make(tmp_path / "t.pdf", ["x"])]
    )


def test_compress(client, tmp_path):
    big = tmp_path / "big.jpg"
    with Image.open(F / "sky.jpg") as im:
        noise = Image.effect_noise((3000, 1875), 40).convert("RGB")
        Image.blend(im.convert("RGB").resize(noise.size), noise, 0.3).save(
            big, quality=97
        )
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_image((50, 50, 545, 360), filename=big)
    page.insert_text((72, 500), "still text")
    doc.save(tmp_path / "heavy.pdf")
    before = (tmp_path / "heavy.pdf").stat().st_size
    sizes = []
    for level in ("light", "balanced", "strong"):
        j = run(client, "compress-pdf", [tmp_path / "heavy.pdf"], level=level)
        out = pdf(client, j)
        assert "still text" in out[0].get_text()
        sizes.append(j["outputSizes"][0])
        a, b = (Image.frombytes("RGB", *shot(d[0])) for d in (doc, out))
        assert max(ImageStat.Stat(ImageChops.difference(a, b)).mean) < 12
    assert before > sizes[0] > sizes[1] > sizes[2]
    small = make(tmp_path / "small.pdf", ["x"])
    tight = run(client, "compress-pdf", [small])
    again = tmp_path / "tight.pdf"
    again.write_bytes(result(client, tight).read())
    k = run(client, "compress-pdf", [again])
    assert k["outputSizes"][0] <= again.stat().st_size


# Drawing on pages


@pytest.mark.parametrize("rotate", [0, 90, 180, 270])
def test_overlays_follow_the_visible_page(client, tmp_path, rotate):
    path = make(tmp_path / "p.pdf", ["x", "y"], rotate=rotate)
    sign = signature(tmp_path / "sign.png")
    j = run(
        client,
        "stamp-pdf",
        [path, sign],
        mark="image",
        position="bottom right",
        width=30,
    )
    doc = pdf(client, j)
    # Last page only by default, bottom right as the reader sees it.
    assert ink(doc[1], CORNER) > 0.02
    assert ink(doc[0], CORNER) < 0.005
    others = [(0, 0.8, 0.4, 1), (0.6, 0, 1, 0.2)]
    assert all(ink(doc[1], b) < 0.02 for b in others)
    # A flat mark must be wider than tall, so it was not turned sideways.
    pix = doc[1].get_pixmap(alpha=False)
    im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples).convert("L")
    box = (
        im.crop((im.width * 0.6, im.height * 0.8, im.width, im.height))
        .point(lambda v: 255 * (v < 160))
        .getbbox()
    )
    assert box[2] - box[0] > 2 * (box[3] - box[1])
    k = run(client, "page-numbers", [path], position="bottom right", style="page-total")
    numbered = pdf(client, k)
    assert "Page 2 of 2" in " ".join(numbered[1].get_text().split())
    assert ink(numbered[0], CORNER) > 0


def test_stamp_needs_its_inputs(client, tmp_path):
    path = make(tmp_path / "p.pdf", ["x"])
    assert "signature" in error(client, "stamp-pdf", [path], mark="image")
    sign = signature(tmp_path / "sign.png")
    assert "Add a PDF" in error(client, "stamp-pdf", [sign], mark="image")
    assert "text" in error(client, "stamp-pdf", [path], mark="text", text=" ")


def test_watermark(client, tmp_path):
    path = make(tmp_path / "p.pdf", ["x", "y"])
    doc = pdf(
        client, run(client, "pdf-watermark", [path], text="CONFIDENTIAL", opacity=40)
    )
    assert all("CONFIDENTIAL" in p.get_text() for p in doc)
    direction = next(
        line["dir"]
        for b in doc[0].get_text("dict")["blocks"]
        for line in b.get("lines", [])
        if "CONF" in "".join(s["text"] for s in line["spans"])
    )
    assert 0.2 < abs(direction[1]) < 0.98
    assert words(pymupdf.open(path)) == [["x"], ["y"]]


def test_text_in_other_scripts(client, tmp_path):
    path = make(tmp_path / "p.pdf", ["x"])
    for text in ("Café № 5", "منظور شدہ", "承認済み"):
        doc = pdf(
            client, run(client, "stamp-pdf", [path], text=text, pages="1", width=40)
        )
        assert ink(doc[0], CORNER) > 0.001, text


def test_page_number_options(client, tmp_path):
    path = make(tmp_path / "p.pdf", ["x"] * 4)
    j = run(client, "page-numbers", [path], pages="2-", start=5, style="number")
    assert [w[1:] for w in words(pdf(client, j))] == [[], ["5"], ["6"], ["7"]]


# Forms


@pytest.fixture
def form(tmp_path):
    doc = pymupdf.open()
    page = doc.new_page()
    specs = [
        ("name", pymupdf.PDF_WIDGET_TYPE_TEXT, {}),
        ("agree", pymupdf.PDF_WIDGET_TYPE_CHECKBOX, {}),
        (
            "size",
            pymupdf.PDF_WIDGET_TYPE_COMBOBOX,
            {"choice_values": ["Small", "Large"]},
        ),
    ]
    for i, (name, kind, extra) in enumerate(specs):
        w = pymupdf.Widget()
        w.field_name, w.field_type = name, kind
        w.rect = pymupdf.Rect(72, 100 + 50 * i, 300, 125 + 50 * i)
        for k, v in extra.items():
            setattr(w, k, v)
        page.add_widget(w)
    path = tmp_path / "form.pdf"
    doc.save(path)
    return path


def test_fill_form(client, form):
    data = client.post(
        "/api/preview/fill-pdf-form", files={"file": (form.name, form.read_bytes())}
    ).json()
    assert [(f["name"], f["type"]) for f in data["fields"]] == [
        ("name", "text"),
        ("agree", "checkbox"),
        ("size", "choice"),
    ]
    assert data["fields"][2]["choices"] == ["Small", "Large"]
    values = json.dumps({"name": "Zoë Ali", "agree": True, "size": "Large"})
    doc = pdf(client, run(client, "fill-pdf-form", [form], values=values))
    found = {w.field_name: w.field_value for w in doc[0].widgets()}
    assert found["name"] == "Zoë Ali" and found["size"] == "Large"
    assert found["agree"] not in ("Off", False, "")
    flat = pdf(
        client, run(client, "fill-pdf-form", [form], values=values, flatten=True)
    )
    assert not list(flat[0].widgets())
    assert "Ali" in flat[0].get_text() and "Large" in flat[0].get_text()
    assert "no form" in error(client, "fill-pdf-form", [F / "first.pdf"], values="{}")


def test_fill_radio_buttons(client, tmp_path):
    path = tmp_path / "radio.pdf"
    with pikepdf.new() as doc:
        page = doc.add_blank_page().obj
        name = pikepdf.Name
        group = doc.make_indirect(
            pikepdf.Dictionary(FT=name.Btn, Ff=1 << 15, T="Colour", V=name.Red)
        )
        kids = []
        for i, state in enumerate(("/Red", "/Blue")):
            look = pikepdf.Dictionary()
            for s in (state, "/Off"):
                look[s] = doc.make_stream(
                    b"0 0 9 9 re f",
                    Type=name.XObject,
                    Subtype=name.Form,
                    BBox=[0, 0, 9, 9],
                )
            kid = pikepdf.Dictionary(
                Type=name.Annot,
                Subtype=name.Widget,
                Parent=group,
                Rect=[72, 600 - 30 * i, 90, 618 - 30 * i],
                AP=pikepdf.Dictionary(N=look),
                AS=name.Off if i else name.Red,
            )
            kids.append(doc.make_indirect(kid))
        group.Kids = pikepdf.Array(kids)
        page.Annots = pikepdf.Array(kids)
        doc.Root.AcroForm = pikepdf.Dictionary(Fields=pikepdf.Array([group]))
        doc.save(path)
    data = client.post(
        "/api/preview/fill-pdf-form", files={"file": (path.name, path.read_bytes())}
    ).json()
    assert data["fields"][0]["choices"] == ["Red", "Blue"]
    assert data["fields"][0]["value"] == "Red"
    j = run(client, "fill-pdf-form", [path], values=json.dumps({"Colour": "Blue"}))
    with pikepdf.open(result(client, j)) as doc:
        states = [str(k.AS) for k in doc.pages[0].Annots]
        assert states == ["/Off", "/Blue"]
        assert str(doc.Root.AcroForm.Fields[0].V) == "/Blue"


# OCR


def scan(path, lines, rotate=0):
    """A picture of text. With rotate, it is stored sideways and shown upright."""
    src = pymupdf.open()
    page = src.new_page()
    for i, line in enumerate(lines):
        page.insert_text((72, 100 + 40 * i), line, fontsize=20)
    pix = page.get_pixmap(dpi=200)
    im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    data = BytesIO()
    im.rotate(rotate, expand=True).save(data, "PNG")
    doc = pymupdf.open()
    w, h = page.rect.br
    page = doc.new_page(width=h if rotate % 180 else w, height=w if rotate % 180 else h)
    page.insert_image(page.rect, stream=data.getvalue())
    page.set_rotation(rotate)
    doc.save(path)
    return path


def test_ocr_makes_scans_searchable(client, tmp_path):
    path = scan(tmp_path / "scan.pdf", ["Invoice number 48213", "Total due 950 rupees"])
    assert not pymupdf.open(path)[0].get_text().strip()
    j = run(client, "ocr-pdf", [path])
    doc = pdf(client, j)
    text = doc[0].get_text()
    assert "Invoice number 48213" in text and "950" in text
    # The text sits where the word is printed, so selecting it works.
    hit = doc[0].search_for("48213")[0]
    assert 72 < hit.x0 < 320 and 75 < hit.y0 < 105
    a, b = (Image.frombytes("RGB", *shot(d[0])) for d in (pymupdf.open(path), doc))
    assert ImageChops.difference(a, b).getbbox() is None
    k = run(client, "ocr-pdf", [path], output="text")
    assert b"48213" in result(client, k).read()
    done = tmp_path / "done.pdf"
    done.write_bytes(result(client, j).read())
    assert "already" in error(client, "ocr-pdf", [done])


# Redaction


def private(path):
    """Put the same secret in every place a PDF can keep text."""
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 100), "Account holder Marigold Quux, public words")
    page.insert_text((72, 130), "Mail marigold@example.com or call +92 300 1234567")
    page.insert_text(
        (72, 160), "Card 4111 1111 1111 1111, reference 4111 1111 1111 1112"
    )
    page.add_text_annot((300, 300), "Marigold Quux note")
    page.insert_link(
        {
            "kind": pymupdf.LINK_URI,
            "from": pymupdf.Rect(72, 120, 200, 135),
            "uri": "mailto:marigold@example.com",
        }
    )
    w = pymupdf.Widget()
    w.field_name, w.field_type = "holder", pymupdf.PDF_WIDGET_TYPE_TEXT
    w.rect, w.field_value = pymupdf.Rect(72, 200, 300, 220), "Marigold Quux"
    page.add_widget(w)
    doc.new_page().insert_text((72, 100), "Second page, Marigold Quux again")
    doc.set_metadata({"title": "Marigold Quux file", "author": "Marigold Quux"})
    doc.set_xml_metadata(
        "<x:xmpmeta xmlns:x='adobe:ns:meta/'>Marigold Quux</x:xmpmeta>"
    )
    doc.set_toc([[1, "Marigold Quux", 1]])
    doc.embfile_add("secret.txt", b"Marigold Quux")
    doc.save(path)
    return path


def test_redaction_removes_the_text_everywhere(client, tmp_path):
    path = private(tmp_path / "private.pdf")
    j = run(client, "redact-pdf", [path], terms="marigold quux; marigold@example.com")
    raw = result(client, j).read()
    doc = pdf(client, j)
    assert "Marigold" not in "".join(p.get_text() for p in doc)
    assert "public words" in doc[0].get_text()
    haystack = everything(raw).lower()
    for secret in ("marigold", "quux"):
        for form in (
            secret.encode(),
            secret.encode("utf-16-be"),
            secret.encode().hex().encode(),
        ):
            assert form not in haystack
    assert doc.embfile_count() == 0 and not doc.get_toc()
    # Black boxes cover the place where the name was.
    assert ink(doc[0], (0.27, 0.108, 0.33, 0.12)) > 0.5
    note, rows = table(client, j)
    assert [r[1] for r in rows] == [1, 2]
    assert "marigold" not in json.dumps(j).lower() + note.lower()
    assert path.read_bytes() != raw


def test_redaction_patterns(client, tmp_path):
    path = private(tmp_path / "private.pdf")
    j = run(
        client, "redact-pdf", [path], terms="", emails=True, phones=True, cards=True
    )
    text = "".join(p.get_text() for p in pdf(client, j))
    assert "example.com" not in text and "1234567" not in text
    assert "1111 1111 1111 1111" not in text
    # A number that fails the card checksum is not a card.
    assert "4111 1111 1111 1112" in text


def test_redaction_blanks_scanned_pixels(client, tmp_path):
    path = scan(tmp_path / "scan.pdf", ["TOPSECRET", "visible"])
    ocr = tmp_path / "ocr.pdf"
    ocr.write_bytes(result(client, run(client, "ocr-pdf", [path])).read())
    for source, options in (
        (ocr, {"terms": "TOPSECRET"}),
        (
            path,
            {
                "mode": "area",
                "left": 10,
                "top": 8,
                "right": 60,
                "bottom": 13,
                "pages": "1",
            },
        ),
    ):
        doc = pdf(client, run(client, "redact-pdf", [source], **options))
        # Pull the picture out, so a box drawn on top cannot hide a failure.
        xref = doc[0].get_images()[0][0]
        pix = pymupdf.Pixmap(doc, xref)
        im = Image.open(BytesIO(pix.tobytes("png"))).convert("L")
        band = im.crop(
            (
                int(im.width * 0.13),
                int(im.height * 0.1),
                int(im.width * 0.3),
                int(im.height * 0.118),
            )
        )
        low, high = band.getextrema()
        assert high - low < 10
        below = im.crop(
            (
                int(im.width * 0.12),
                int(im.height * 0.15),
                int(im.width * 0.3),
                int(im.height * 0.17),
            )
        )
        assert below.getextrema()[0] < 100


def test_redaction_reaches_hidden_content(client, tmp_path):
    doc = pymupdf.open()
    page = doc.new_page()
    layer = doc.add_ocg("hidden", on=False)
    page.insert_text((72, 100), "shown Marigold")
    page.insert_text((72, 130), "layer Marigold", oc=layer)
    page.insert_text((72, 700), "cropped Marigold")
    page.set_cropbox(pymupdf.Rect(0, 0, 595, 400))
    doc.save(tmp_path / "hidden.pdf")
    j = run(client, "redact-pdf", [tmp_path / "hidden.pdf"], terms="Marigold")
    out = pdf(client, j)
    out[0].set_cropbox(out[0].mediabox)
    assert "Marigold" not in out[0].get_text(flags=0)
    assert not re.search(b"marigold", everything(result(client, j).read()).lower())


def test_redaction_reports_nothing_found(client, tmp_path):
    path = make(tmp_path / "p.pdf", ["plain"])
    message = error(client, "redact-pdf", [path], terms="Marigold")
    assert "found" in message and "Marigold" not in message
    assert "Enter" in error(client, "redact-pdf", [path], terms=" ")


# Passwords


def test_password(client, tmp_path, caplog):
    secret = "Str0ng ünique"
    j = run(
        client,
        "pdf-password",
        [F / "first.pdf"],
        action="add",
        password=secret,
        repeat=secret,
    )
    data = result(client, j).read()
    with pytest.raises(pikepdf.PasswordError):
        pikepdf.open(BytesIO(data))
    with pikepdf.open(BytesIO(data), password=secret) as doc:
        assert doc.encryption.R == 6 and doc.encryption.bits == 256
    locked = tmp_path / "locked.pdf"
    locked.write_bytes(data)
    wrong = error(client, "pdf-password", [locked], action="remove", password="nope")
    assert "password" in wrong.lower() and "nope" not in wrong
    k = run(client, "pdf-password", [locked], action="remove", password=secret)
    with pikepdf.open(result(client, k)) as doc:
        assert not doc.is_encrypted and len(doc.pages) == 1
    for bad in ({"password": ""}, {"password": secret, "repeat": "other"}):
        assert (
            "password"
            in error(
                client, "pdf-password", [F / "first.pdf"], action="add", **bad
            ).lower()
        )
    stored = client.app.state.runner.store.path.read_bytes()
    assert secret not in json.dumps([j, k]) + caplog.text
    assert secret.encode() not in stored


def test_restrictions_need_the_owner_password(client, tmp_path):
    path = tmp_path / "limited.pdf"
    with pikepdf.open(F / "first.pdf") as doc:
        doc.save(path, encryption=pikepdf.Encryption(owner="boss", user=""))
    assert (
        "password"
        in error(client, "pdf-password", [path], action="remove", password="").lower()
    )
    j = run(client, "pdf-password", [path], action="remove", password="boss")
    with pikepdf.open(result(client, j)) as doc:
        assert not doc.is_encrypted


def test_zip_of_split_pages(client, tmp_path):
    path = make(tmp_path / "book.pdf", range(3))
    j = run(client, "split-pdf", [path], mode="every", size=1)
    with ZipFile(result(client, j, j["bundle"])) as z:
        assert z.namelist() == ["book-1.pdf", "book-2.pdf", "book-3.pdf"]


@pytest.mark.parametrize("rotate", [0, 90, 180, 270])
def test_redaction_keeps_neighbouring_lines(client, tmp_path, rotate):
    doc = pymupdf.open()
    page = doc.new_page()
    for i, line in enumerate(
        ("above words here", "my Marigold line", "below words here")
    ):
        page.insert_text((72, 100 + 12 * i), line, fontsize=11)
    page.set_rotation(rotate)
    path = tmp_path / "tight.pdf"
    doc.save(path)
    out = pdf(client, run(client, "redact-pdf", [path], terms="Marigold"))
    assert (
        " ".join(out[0].get_text().split())
        == "above words here my line below words here"
    )
    # The same word as an area, measured on the page as the reader sees it.
    box = pymupdf.Rect(60, 104, 200, 106) * page.rotation_matrix
    w, h = page.rect.br
    j = run(
        client,
        "redact-pdf",
        [path],
        mode="area",
        left=int(100 * box.x0 / w),
        right=int(100 * box.x1 / w) + 1,
        top=int(100 * box.y0 / h),
        bottom=int(100 * box.y1 / h) + 1,
    )
    text = pdf(client, j)[0].get_text()
    assert "Marigold" not in text and "below" in text


@pytest.mark.parametrize("rotate", [90, 180])
def test_redaction_blanks_rotated_scans(client, tmp_path, rotate):
    path = scan(tmp_path / "scan.pdf", ["TOPSECRET", "visible"], rotate)
    ocr = tmp_path / "ocr.pdf"
    ocr.write_bytes(result(client, run(client, "ocr-pdf", [path])).read())
    doc = pdf(client, run(client, "redact-pdf", [ocr], terms="TOPSECRET"))
    pix = pymupdf.Pixmap(doc, doc[0].get_images()[0][0])
    im = (
        Image.open(BytesIO(pix.tobytes("png")))
        .convert("L")
        .rotate(-rotate, expand=True)
    )
    w, h = im.size
    assert im.crop((0, 0, w, int(h * 0.13))).getextrema()[0] > 250
    assert im.crop((0, int(h * 0.14), w, int(h * 0.18))).getextrema()[0] < 100
