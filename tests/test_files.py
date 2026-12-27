import json
import time
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend.core.registry import tools
from backend.main import create

F = Path(__file__).parent / "fixtures"


@pytest.fixture
def client(tmp_path):
    url = "http://127.0.0.1:8765"
    with TestClient(create(home=tmp_path), base_url=url) as c:
        c.headers.update(
            {"Origin": url, "x-workbench": c.get("/api/session").json()["token"]}
        )
        yield c


def submit(c, key, files, **kwargs):
    opts = {k: v["default"] for k, v in tools[key]["options"]["properties"].items()}
    opts.update(kwargs)
    items = [f if isinstance(f, dict) else {} for f in files]
    return c.post(
        "/api/jobs",
        data={"data": json.dumps({"tool": key, "options": opts, "items": items})},
        files={
            f"file{i}": (f.name, f.read_bytes())
            for i, f in enumerate(files)
            if isinstance(f, Path)
        },
    )


def complete(c, r):
    assert r.is_success, r.text
    for _ in range(300):
        job = next(j for j in c.get("/api/jobs").json() if j["id"] == r.json()["id"])
        if job["state"] not in ["queued", "running"]:
            return job
        time.sleep(0.05)
    raise AssertionError("timeout")


def result(c, j, i=0):
    assert j["state"] == "done", j
    return BytesIO(c.get(f"/api/results/{j['id']}/{i}").content)


@pytest.mark.parametrize("fmt", ["webp", "png", "jpeg"])
def test_conversion(client, fmt):
    j = complete(
        client,
        submit(
            client,
            "image-converter",
            [F / "tile.png", F / "sky.jpg", F / "tile.webp"],
            format=fmt,
        ),
    )
    for i in range(3):
        im = Image.open(result(client, j, i))
        im.load()
        assert im.format == fmt.upper() and im.size == (640, 400)
        if i == 0:
            if fmt == "jpeg":
                assert min(im.getpixel((0, 0))) > 245
            else:
                assert im.getpixel((0, 0))[3] == 0
    from zipfile import ZipFile

    assert ZipFile(result(client, j, 3)).testzip() is None


def test_bad_image(client, tmp_path):
    f = tmp_path / "invalid.png"
    f.write_bytes(b"")
    assert submit(client, "image-converter", [f]).status_code == 400
    f.write_bytes((F / "tile.png").read_bytes()[:150])
    assert complete(client, submit(client, "image-converter", [f]))["state"] == "error"


def test_pdf(client):
    import pikepdf

    j = complete(
        client, submit(client, "merge-pdf", [F / "second.pdf", F / "first.pdf"])
    )
    with pikepdf.open(result(client, j)) as pdf:
        assert [p.mediabox[2] for p in pdf.pages] == [600, 500]
        assert not pdf.check_pdf_syntax()
    k = complete(
        client,
        submit(client, "merge-pdf", [{"job": j["id"], "index": 0}, F / "first.pdf"]),
    )
    with pikepdf.open(result(client, k)) as pdf:
        assert len(pdf.pages) == 3


def test_bad_pdf(client, tmp_path):
    for content in [(F / "tile.png").read_bytes(), b"%PDF-1.4 junk"]:
        f = tmp_path / "bad.pdf"
        f.write_bytes(content)
        assert (
            complete(client, submit(client, "merge-pdf", [f, F / "first.pdf"]))["state"]
            == "error"
        )


def test_lease(client):
    j = complete(client, submit(client, "image-converter", [F / "tile.png"]))
    key = j["id"]
    path = f"/api/results/{key}/lease/test"
    assert client.post(path, json={}).is_success
    runner = client.app.state.runner
    runner.jobs[key]["expires"] = 0
    assert client.get("/api/jobs").json()
    linked = submit(client, "image-converter", [{"job": key, "index": 0}])
    assert client.post(path + "?release=true", json={}).is_success
    k = complete(client, linked)
    assert Image.open(result(client, k)).size == (640, 400)
    assert client.get(f"/api/results/{key}/0").status_code == 404


def test_limits_cancel_quit(client):
    jobs = [
        submit(client, "image-converter", [F / "tile.png"] * 12).json()
        for _ in range(4)
    ]
    states = [j["state"] for j in client.get("/api/jobs").json()]
    assert states.count("running") == 2 and states.count("queued") == 2
    assert client.post("/api/quit", json={}).json()["warning"]
    for j in reversed(jobs):
        client.post("/api/jobs/" + j["id"] + "/cancel", json={})
    time.sleep(0.2)
    assert all(j["state"] == "cancelled" for j in client.get("/api/jobs").json())
    assert not any(client.app.state.runner.base.iterdir())


def test_specific_errors(client):
    j = complete(client, submit(client, "image-converter", [F / "first.pdf"]))
    assert "damaged image" in j["error"]


def test_secret_never_in_job_history_errors_or_logs(client, monkeypatch, caplog):
    props = tools["image-converter"]["options"]["properties"]
    secret = "sample-private-value"
    monkeypatch.setitem(
        props, "password", {"secret": True, "type": "string", "default": ""}
    )
    for sample in ["tile.png", "first.pdf"]:
        j = complete(
            client, submit(client, "image-converter", [F / sample], password=secret)
        )
        assert secret not in json.dumps(j)
    assert "secret options" in j["error"]
    assert secret not in caplog.text
    assert secret.encode() not in client.app.state.runner.store.path.read_bytes()


def test_large(client, tmp_path):
    import struct
    import zlib

    data = bytearray((F / "tile.png").read_bytes())
    data[16:24] = struct.pack(">II", 20000, 20000)
    data[29:33] = struct.pack(">I", zlib.crc32(data[12:29]))
    f = tmp_path / "huge.png"
    f.write_bytes(data)
    assert (
        "megapixels"
        in complete(client, submit(client, "image-converter", [f]))["error"]
    )
    assert (
        client.post(
            "/api/jobs", headers={"Content-Length": str(3 * 1024**3)}
        ).status_code
        == 413
    )


def test_48mp(client, tmp_path):
    photo = tmp_path / "photo.jpg"
    with Image.new("RGB", (8000, 6000), "navy") as image:
        image.save(photo)
    j = complete(client, submit(client, "image-converter", [photo], format="png"))
    with Image.open(result(client, j)) as out:
        out.load()
        assert out.size == (8000, 6000)


def test_large_streamed_batch(client, tmp_path):
    photo = tmp_path / "large.png"
    with Image.new("RGB", (5000, 5000), "red") as image:
        image.save(photo, compress_level=0)
    assert photo.stat().st_size * 2 > 128 * 1024**2
    with photo.open("rb") as a, photo.open("rb") as b:
        data = {
            "tool": "image-converter",
            "items": [{}, {}],
            "options": {"format": "jpeg", "quality": 85, "background": "#ffffff"},
        }
        j = complete(
            client,
            client.post(
                "/api/jobs",
                data={"data": json.dumps(data)},
                files={"file0": ("a.png", a), "file1": ("b.png", b)},
            ),
        )
    for i in range(2):
        with Image.open(result(client, j, i)) as out:
            out.load()
            assert out.size == (5000, 5000)


def test_partial_batch(client, monkeypatch):
    # Exercise the same path using a small manifest override.
    large = F / "sky.jpg"
    maximum = large.stat().st_size - 1
    monkeypatch.setitem(tools["image-converter"]["limits"], "fileBytes", maximum)
    j = complete(
        client,
        submit(client, "image-converter", [F / "tile.png", large, F / "tile.webp"]),
    )
    assert len(j["files"]) == 3
    assert all(
        s in j["warnings"][0] for s in [large.name, f"{maximum:,}", f"{maximum + 1:,}"]
    )
    for i in range(2):
        Image.open(result(client, j, i)).verify()


def test_omitted(client):
    j = complete(
        client,
        submit(
            client,
            "image-converter",
            [{"omitted": "oversized.png", "bytes": 500000001}, F / "sky.jpg"],
        ),
    )
    assert "500,000,000" in j["warnings"][0] and "500,000,001" in j["warnings"][0]
    Image.open(result(client, j)).verify()
