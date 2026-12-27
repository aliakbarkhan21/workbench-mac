# ruff: noqa: F811
import csv
import hashlib
import json
import os
import stat
import struct
import zlib
from io import StringIO
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

import pytest
from test_files import F, client, complete, result, submit  # noqa: F401

from backend.core.names import clean


def table(c, j):
    assert j["state"] == "done", j
    assert j["report"]
    data = c.get(f"/api/jobs/{j['id']}/report").json()
    return data["note"], [row["cells"] for row in data["rows"]]


def sheet(c, j):
    return list(csv.reader(StringIO(result(c, j).read().decode("utf-8-sig"))))


def put(folder, name, data):
    path = folder / name
    path.write_bytes(data)
    return path


def browse(c, path):
    return c.post(
        "/api/preview/extract-zip", files={"file": (path.name, path.read_bytes())}
    )


def rename_plan(c, names, **options):
    from backend.core.registry import tools

    props = tools["batch-rename"]["options"]["properties"]
    values = {k: v["default"] for k, v in props.items()} | options
    return c.post(
        "/api/preview/batch-rename",
        data={"data": json.dumps({"names": names, "options": values})},
    )


# Shared behaviour


@pytest.mark.parametrize(
    "name,expected",
    [
        ("Ali's notes, final & signed.pdf", "Ali's notes, final & signed.pdf"),
        ("../../etc/passwd", "passwd"),
        ("a\\b\\c.txt", "c.txt"),
        ("..", "file"),
        (".gitignore", ".gitignore"),
        ("tab\there:now\u202egnp.exe", "tab_here_now_gnp.exe"),
    ],
)
def test_clean_keeps_real_names(name, expected):
    assert clean(name) == expected


def test_clean_keeps_the_extension_of_long_names():
    name = clean("é" * 300 + ".jpeg")
    assert name.endswith("é.jpeg") and len(name.encode()) <= 200


def test_modified_dates_survive_a_save(client, tmp_path):
    data = {
        "tool": "create-zip",
        "options": {"name": "dated", "compression": "deflate"},
        "items": [{"modified": 1600000000000}],
    }
    j = complete(
        client,
        client.post(
            "/api/jobs", data={"data": json.dumps(data)}, files={"file0": ("a", b"x")}
        ),
    )
    with ZipFile(result(client, j)) as z:
        assert z.infolist()[0].date_time[:2] == (2020, 9)


# File Inspector


def test_inspect_names_types_by_content(client, tmp_path):
    from PIL import Image

    Image.new("RGB", (30, 20)).save(tmp_path / "photo.png")
    os.rename(tmp_path / "photo.png", tmp_path / "photo.jpg")
    with ZipFile(tmp_path / "letter.docx", "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", "<w/>")
    with ZipFile(tmp_path / "files.zip", "w") as z:
        z.writestr("a.txt", "a")
        z.writestr("b.txt", "b")
    files = [
        tmp_path / "photo.jpg",
        F / "first.pdf",
        put(tmp_path, "notes.txt", "one\ntwo\nthree é".encode()),
        tmp_path / "letter.docx",
        tmp_path / "files.zip",
        put(tmp_path, "song", b"ID3\x04" + bytes(40)),
        put(tmp_path, "blob.bin", bytes(range(256))),
        put(tmp_path, "data.json", b'{"a": 1}'),
        put(tmp_path, "=cmd.txt", b"hello"),
    ]
    j = complete(client, submit(client, "file-inspector", files))
    note, rows = table(client, j)
    found = {r[0]: r[1:] for r in rows}
    assert note == "9 files checked. 1 has an extension that doesn't match its content."
    assert found["photo.jpg"][0] == "PNG image"
    assert found["photo.jpg"][2] == "Should be .png"
    assert "30 × 20" in found["photo.jpg"][3]
    assert found["first.pdf"][0] == "PDF document"
    assert "page" in found["first.pdf"][3]
    assert found["first.pdf"][1] == (F / "first.pdf").stat().st_size
    assert found["notes.txt"][0] == "Text" and "3 lines" in found["notes.txt"][3]
    assert found["letter.docx"][0] == "Word document"
    assert found["letter.docx"][2] == "Matches"
    assert "2 files" in found["files.zip"][3]
    assert found["song"][0] == "MP3 audio" and found["song"][2] == "Missing, use .mp3"
    assert found["blob.bin"][0] == "Unknown binary data"
    assert found["data.json"][0] == "JSON"
    out = sheet(client, j)
    assert out[0] == ["File", "Type", "Size", "Extension", "Details"]
    # A spreadsheet must never run a file name as a formula.
    assert out[-1][0] == "'=cmd.txt"


def test_inspect_survives_damaged_files(client, tmp_path):
    files = [
        put(tmp_path, "bad.png", (F / "tile.png").read_bytes()[:20]),
        put(tmp_path, "bad.pdf", b"%PDF-1.4 junk"),
        put(tmp_path, "bad.zip", b"PK\x03\x04junk"),
    ]
    _, rows = table(client, complete(client, submit(client, "file-inspector", files)))
    assert [r[4] for r in rows] == ["Damaged or incomplete"] * 3


# File Checksums


@pytest.mark.parametrize("name", ["sha256", "sha512", "sha1", "md5", "crc32"])
def test_checksums(client, name):
    files = [F / "sky.jpg", F / "notes.txt"]
    j = complete(client, submit(client, "file-checksums", files, algorithm=name))
    digest = lambda data: (
        f"{zlib.crc32(data):08x}"
        if name == "crc32"
        else hashlib.new(name, data).hexdigest()
    )
    expected = [(f.name, digest(f.read_bytes())) for f in files]
    _, rows = table(client, j)
    assert [(r[0], r[1]) for r in rows] == expected
    assert j["files"] == [f"checksums-{name}.txt"]
    text = result(client, j).read().decode()
    assert text == "".join(f"{d}  {n}\n" for n, d in expected)


def test_checksum_compare(client):
    path = F / "sky.jpg"
    good = hashlib.sha256(path.read_bytes()).hexdigest()
    run = lambda **kw: complete(
        client, submit(client, "file-checksums", [path, F / "notes.txt"], **kw)
    )
    note, rows = table(client, run(expected=f"  {good.upper()} "))
    assert [r[2] for r in rows] == ["Match", "No match"]
    assert note == "1 of 2 files matches the expected checksum."
    note, _ = table(client, run(expected="0" * 64))
    assert note == "No file matches the expected checksum."
    assert "MD5" in run(expected="0" * 32)["error"]
    assert "hexadecimal" in run(expected="not a checksum")["error"]


# Create ZIP


def test_create_zip(client, tmp_path):
    other = tmp_path / "other"
    other.mkdir()
    files = [
        put(tmp_path, "Résumé, v2.txt", b"hello " * 500),
        put(other, "résumé, V2.txt", b"second"),
        F / "sky.jpg",
    ]
    before = [f.read_bytes() for f in files]
    j = complete(client, submit(client, "create-zip", files, name="My/files.zip"))
    assert j["files"] == ["files.zip"] and j["bundle"] is None
    with ZipFile(result(client, j)) as z:
        assert z.testzip() is None
        assert z.namelist() == ["Résumé, v2.txt", "résumé, V2 (1).txt", "sky.jpg"]
        assert [z.read(n) for n in z.namelist()] == before
        info = z.infolist()[0]
        assert info.compress_type == ZIP_DEFLATED and info.compress_size < 200
        assert info.external_attr >> 16 == stat.S_IFREG | 0o644
    assert [f.read_bytes() for f in files] == before
    k = complete(client, submit(client, "create-zip", files, compression="store"))
    with ZipFile(result(client, k)) as z:
        assert {i.compress_type for i in z.infolist()} == {ZIP_STORED}
    # An archive is a real result here, so saving must include it.
    client.post("/api/settings", json={"folder": str(tmp_path / "saved")})
    assert client.post(f"/api/jobs/{j['id']}/save", json={}).is_success
    assert [p.name for p in (tmp_path / "saved").iterdir()] == ["files.zip"]


# Extract ZIP


def archive(path, entries):
    with ZipFile(path, "w", ZIP_DEFLATED) as z:
        for name, data in entries:
            z.writestr(name, data)
    return path


def link(name, mode=stat.S_IFLNK):
    info = ZipInfo(name)
    info.create_system = 3
    info.external_attr = (mode | 0o777) << 16
    return info


def test_browse_and_extract(client, tmp_path):
    path = archive(
        tmp_path / "trip.zip",
        [
            ("docs/read me.txt", b"read"),
            ("docs/deep/a.txt", b"aaa"),
            ("docs/empty/", b""),
            ("photo.bin", b"p" * 1000),
            ("__MACOSX/._photo.bin", b"junk"),
        ],
    )
    data = browse(client, path).json()
    assert [r["cells"][0] for r in data["rows"]] == [
        "docs/read me.txt",
        "docs/deep/a.txt",
        "photo.bin",
        "__MACOSX/._photo.bin",
    ]
    assert [r["selected"] for r in data["rows"]] == [True, True, True, False]
    assert data["rows"][2]["cells"][1] == 1000
    j = complete(client, submit(client, "extract-zip", [path]))
    assert j["files"][:-1] == [
        "trip/docs/read me.txt",
        "trip/docs/deep/a.txt",
        "trip/photo.bin",
    ]
    assert result(client, j, 1).read() == b"aaa"
    with ZipFile(result(client, j, j["bundle"])) as z:
        assert z.namelist() == j["files"][:-1]
    k = complete(client, submit(client, "extract-zip", [path], entries="1,3"))
    assert k["files"][:-1] == ["trip/docs/deep/a.txt", "trip/__MACOSX/._photo.bin"]
    target = tmp_path / "saved"
    client.post("/api/settings", json={"folder": str(target)})
    for _ in range(2):
        assert client.post(f"/api/jobs/{j['id']}/save", json={}).is_success
    found = sorted(
        p.relative_to(target).as_posix() for p in target.rglob("*") if p.is_file()
    )
    assert found == sorted(
        f"{top}/{name}"
        for top in ("trip", "trip (1)")
        for name in ("docs/deep/a.txt", "docs/read me.txt", "photo.bin")
    )


def test_extract_blocks_unsafe_entries(client, tmp_path):
    path = tmp_path / "evil.zip"
    archive(
        path,
        [
            ("../escape.txt", b"x"),
            ("/etc/absolute.txt", b"x"),
            ("ok/../../up.txt", b"x"),
            ("..\\windows.txt", b"x"),
            ("C:\\drive.txt", b"x"),
            (link("shortcut"), "/etc/passwd"),
            (link("pipe", stat.S_IFIFO), ""),
            ("node", b"file"),
            ("node/child.txt", b"x"),
            ("safe.txt", b"safe"),
        ],
    )
    rows = browse(client, path).json()["rows"]
    assert [r["blocked"] for r in rows] == [True] * 7 + [False, True, False]
    assert not any(r["selected"] for r in rows if r["blocked"])
    assert rows[5]["cells"][2] == "Blocked: symbolic link"
    j = complete(client, submit(client, "extract-zip", [path], entries="0-9"))
    assert j["files"][:-1] == ["evil/node", "evil/safe.txt"]
    assert "8 unsafe" in j["warnings"][0]
    base = client.app.state.runner.base
    everything = {p.name for p in tmp_path.rglob("*")}
    assert not everything & {"escape.txt", "up.txt", "windows.txt", "absolute.txt"}
    assert not any(p.is_symlink() for p in base.rglob("*"))
    only = archive(tmp_path / "only.zip", [("../a", b"x")])
    k = complete(client, submit(client, "extract-zip", [only]))
    assert "No safe files" in k["error"]


def test_extract_rejects_bombs(client, tmp_path, monkeypatch):
    bomb = tmp_path / "bomb.zip"
    with ZipFile(bomb, "w", ZIP_DEFLATED) as z, z.open("zeros", "w") as f:
        for _ in range(120):
            f.write(bytes(1_000_000))
    assert "archive bomb" in browse(client, bomb).json()["detail"]
    j = complete(client, submit(client, "extract-zip", [bomb]))
    assert "archive bomb" in j["error"]
    # A header that understates the size must not let extra data through.
    path = archive(tmp_path / "liar.zip", [("a.txt", b"a" * 5000), ("b.txt", b"b")])
    data = path.read_bytes().replace(struct.pack("<I", 5000), struct.pack("<I", 10))
    path.write_bytes(data)
    k = complete(client, submit(client, "extract-zip", [path]))
    assert k["files"] == ["liar/b.txt"] and "a.txt" in k["warnings"][0]
    many = archive(tmp_path / "many.zip", [(f"{i}", b"") for i in range(5001)])
    assert "5,000" in browse(client, many).json()["detail"]


def test_extract_checks_total_size(tmp_path):
    from backend.handlers.files.archive import listing
    from backend.jobs.errors import BadInput

    path = archive(tmp_path / "a.zip", [("a", b"1" * 60), ("b", b"2" * 60)])
    with ZipFile(path) as z:
        assert len(listing(z, "a", {"batchBytes": 120})) == 2
        with pytest.raises(BadInput, match="unpacks to"):
            listing(z, "a", {"batchBytes": 119})


def test_extract_bad_archives(client, tmp_path):
    for data in (b"not a zip", b"PK\x03\x04broken"):
        path = put(tmp_path, "bad.zip", data)
        assert "ZIP" in browse(client, path).json()["detail"]
        j = complete(client, submit(client, "extract-zip", [path]))
        assert "ZIP" in j["error"]
    locked = archive(tmp_path / "locked.zip", [("a", b"a")])
    data = bytearray(locked.read_bytes())
    data[data.index(b"PK\x01\x02") + 8] |= 1
    locked.write_bytes(data)
    row = browse(client, locked).json()["rows"][0]
    assert row["blocked"] and "password" in row["cells"][2]


def test_extract_reads_finder_names(client, tmp_path):
    # Finder writes UTF-8 names without setting the flag that says so.
    path = archive(tmp_path / "finder.zip", [("caf\u00e9.txt", b"x")])
    data = bytearray(path.read_bytes())
    for mark, offset in ((b"PK\x03\x04", 6), (b"PK\x01\x02", 8)):
        at = data.index(mark) + offset
        data[at + 1] &= ~8
    path.write_bytes(data)
    assert browse(client, path).json()["rows"][0]["cells"][0] == "caf\u00e9.txt"


def test_result_named_like_the_bundle_is_kept(client, tmp_path):
    files = [put(tmp_path, "batch.zip", b"one"), put(tmp_path, "b.txt", b"two")]
    j = complete(client, submit(client, "batch-rename", files))
    assert result(client, j, 0).read() == b"one"
    assert j["bundle"] == 2 and j["files"][2] != "batch.zip"
    with ZipFile(result(client, j, 2)) as z:
        assert z.read("batch.zip") == b"one"


# Batch Rename


def test_rename_preview_matches_result(client, tmp_path):
    files = [
        put(tmp_path, "IMG_001.JPG", b"1"),
        put(tmp_path, "IMG_002.JPG", b"2"),
    ]
    options = {
        "find": "IMG_",
        "replace": "Trip ",
        "case": "lower",
        "prefix": "2026-",
        "suffix": "_x",
        "number": "after",
        "start": 9,
        "digits": 3,
        "extension": "lower",
    }
    names = ["2026-trip 001_x-009.jpg", "2026-trip 002_x-010.jpg"]
    plan = rename_plan(client, [f.name for f in files], **options).json()
    assert [r["name"] for r in plan["names"]] == names
    j = complete(client, submit(client, "batch-rename", files, **options))
    assert j["files"][:2] == names
    assert [result(client, j, i).read() for i in range(2)] == [b"1", b"2"]
    assert [f.read_bytes() for f in files] == [b"1", b"2"]
    assert sorted(p.name for p in tmp_path.glob("IMG*")) == [f.name for f in files]


def test_rename_rules(client):
    def plan(names, **options):
        return [
            r["name"] for r in rename_plan(client, names, **options).json()["names"]
        ]

    assert plan(["a.txt", "b.txt"], name="Same") == ["Same.txt", "Same (1).txt"]
    assert plan(["a.txt", "A.TXT"]) == ["a.txt", "A (1).TXT"]
    assert plan(["it's here.txt"], case="title") == ["It's Here.txt"]
    assert plan(["x.txt"], name="a/b:c") == ["a-b-c.txt"]
    assert plan(["cafe\u0301.txt"], find="\u00e9", replace="e") == ["cafe.txt"]
    assert plan([".env"], prefix="old") == ["old.env"]
    assert plan(["a.txt"], number="before", digits=1) == ["1-a.txt"]
    bad = rename_plan(client, ["only.txt"], find="only")
    assert bad.status_code == 400 and "only.txt" in bad.json()["detail"]


def test_rename_preview_rejects_bad_requests(client):
    assert rename_plan(client, ["a"], digits=99).status_code == 400
    assert rename_plan(client, [1]).status_code == 400
    assert rename_plan(client, ["a"] * 501).status_code == 400


# Duplicate Finder


def test_duplicates_reported_without_changes(client, tmp_path):
    files = [
        put(tmp_path, "a.txt", b"same"),
        put(tmp_path, "b.txt", b"diff"),
        put(tmp_path, "copy of a.txt", b"same"),
        put(tmp_path, "c.txt", b"longer"),
        put(tmp_path, "d.txt", b"longer"),
        put(tmp_path, "e.txt", b"longer"),
    ]
    before = {p.name: p.read_bytes() for p in files}
    j = complete(client, submit(client, "duplicate-finder", files))
    note, rows = table(client, j)
    assert rows == [
        [1, "c.txt", 6],
        [1, "d.txt", 6],
        [1, "e.txt", 6],
        [2, "a.txt", 4],
        [2, "copy of a.txt", 4],
    ]
    assert note == "2 sets of identical files. The extra copies take up 16 bytes."
    assert sheet(client, j)[1:] == [[str(x) for x in r] for r in rows]
    assert {p.name: p.read_bytes() for p in files} == before
    k = complete(client, submit(client, "duplicate-finder", files[:2]))
    note, rows = table(client, k)
    assert note == "No duplicates among 2 files." and rows == []


@pytest.mark.parametrize(
    "tool", ["file-inspector", "file-checksums", "create-zip", "extract-zip"]
)
def test_empty_file_gives_readable_error(client, tmp_path, tool):
    r = submit(client, tool, [put(tmp_path, "empty.zip", b"")])
    assert r.status_code == 400 and "empty.zip is empty" in r.json()["detail"]


def test_many_files(client, tmp_path):
    files = [put(tmp_path, f"{i}.txt", str(i % 250).encode()) for i in range(500)]
    note, rows = table(
        client, complete(client, submit(client, "duplicate-finder", files))
    )
    assert len(rows) == 500 and note.startswith("250 sets")
