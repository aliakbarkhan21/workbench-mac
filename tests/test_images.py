from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import pytest
from PIL import Image, ImageOps, TiffImagePlugin
from pillow_heif import register_heif_opener
from test_files import F, client, complete, result, submit  # noqa: F401

register_heif_opener()


def phone(tmp_path):
    # Simulate the orientation and GPS IFD of a portrait phone capture.
    path = tmp_path / "phone.jpg"
    exif = Image.Exif()
    exif[274] = 6
    exif[271] = "Example Camera"
    r = TiffImagePlugin.IFDRational
    exif[34853] = {1: "N", 2: (r(12), r(30), r(0)), 3: "W", 4: (r(45), r(0), r(0))}
    with Image.open(F / "sky.jpg") as im:
        im.save(path, exif=exif, quality=96)
    return path


def process(c, key, paths, **options):
    job = complete(c, submit(c, key, paths, **options))
    im = Image.open(result(c, job))
    im.load()
    return im


@pytest.mark.parametrize("fmt", ["AVIF", "HEIF"])
def test_modern_formats(client, tmp_path, fmt):  # noqa: F811
    path = tmp_path / ("input.avif" if fmt == "AVIF" else "input.heic")
    with Image.open(F / "tile.png") as tile:
        tile.save(path, fmt)
    with Image.open(path) as im:
        assert im.format == fmt
    info = client.post(
        "/api/preview/image-converter", files={"image": (path.name, path.read_bytes())}
    ).json()
    assert info["width"] == 640 and info["preview"].startswith("data:image/webp")
    im = process(client, "image-converter", [path], format="avif")
    assert im.format == "AVIF" and im.size == (640, 400)
    assert im.convert("RGBA").getpixel((0, 0))[3] == 0


def test_orientation_location(client, tmp_path):  # noqa: F811
    path = phone(tmp_path)
    expected = ImageOps.exif_transpose(Image.open(path))
    for remove in (True, False):
        image = process(
            client, "image-converter", [path], format="png", removeLocation=remove
        )
        assert image.size == (400, 640) and image.tobytes() == expected.tobytes()
        assert not image.getexif().get(274)
        assert bool(image.getexif().get_ifd(34853)) != remove


def test_resize(client, tmp_path):  # noqa: F811
    for opts, size in [
        ({"size": "1080x1350"}, (1080, 1350)),
        ({"size": "percent", "percent": 50}, (320, 200)),
        ({"width": 80}, (80, 50)),
    ]:
        im = process(client, "image-resizer", [F / "tile.webp"], **opts)
        assert im.size == size
    padded = process(
        client,
        "image-resizer",
        [phone(tmp_path)],
        size="custom",
        width=300,
        height=300,
        fit="pad",
    )
    assert padded.getbbox() == (56, 0, 244, 300)
    assert (
        "megapixels"
        in complete(
            client, submit(client, "image-resizer", [F / "tile.png"], width=30000)
        )["error"]
    )


def test_rotate_after_phone_orientation(client, tmp_path):  # noqa: F811
    path = phone(tmp_path)
    expected = (
        ImageOps.exif_transpose(Image.open(path))
        .transpose(Image.Transpose.ROTATE_270)
        .transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    )
    im = process(client, "rotate-flip", [path], horizontal=True)
    assert im.size == expected.size and im.tobytes() == expected.tobytes()
    assert not im.getexif()
    im = process(client, "rotate-flip", [F / "tile.png"], turn="0", vertical=True)
    assert (
        im.tobytes()
        == ImageOps.flip(Image.open(F / "tile.png").convert("RGBA")).tobytes()
    )


def test_strip_metadata(client, tmp_path):  # noqa: F811
    path = phone(tmp_path)
    before = path.read_bytes()
    info = client.post(
        "/api/preview/image-metadata", files={"image": (path.name, before)}
    ).json()
    assert (
        info["metadata"]["GPS location"] == "Present"
        and info["metadata"]["Make"] == "Example Camera"
    )
    job = complete(client, submit(client, "image-metadata", [path]))
    data = result(client, job)
    with Image.open(data) as clean:
        assert clean.size == (400, 640)
        assert not clean.getexif() and not clean.getexif().get_ifd(34853)
        assert not clean.info.get("xmp")
        assert b"Example Camera" not in data.getvalue()
    info = client.post(
        "/api/preview/image-metadata", data={"job": job["id"], "index": "0"}
    ).json()
    assert "Make" not in info["metadata"]
    assert path.read_bytes() == before


def test_crop_phone(client, tmp_path):  # noqa: F811
    path = phone(tmp_path)
    im = process(client, "image-cropper", [path], left=25, right=75, top=0, bottom=50)
    expected = ImageOps.exif_transpose(Image.open(path)).crop((100, 0, 300, 320))
    assert im.size == expected.size and im.tobytes() == expected.tobytes()
    assert (
        complete(client, submit(client, "image-cropper", [path], left=99))["state"]
        == "error"
    )


def test_cover_private_pixels(client, tmp_path):  # noqa: F811
    from PIL.PngImagePlugin import PngInfo

    path = tmp_path / "private.png"
    # Two originals differ only inside the selection and in metadata.
    # The flattened outputs must be byte-for-byte indistinguishable.
    original = Image.open(F / "tile.png").convert("RGBA")
    outputs = []
    box = (160, 100, 480, 300)
    for color in [(205, 40, 60, 0), (50, 100, 150, 255)]:
        original.paste(color, box)
        extra = PngInfo()
        extra.add_text("Note", str(color))
        original.save(path, pnginfo=extra, exif=Image.open(phone(tmp_path)).getexif())
        # Preserve the GPS but leave this source in landscape orientation.
        exif = Image.open(path).getexif()
        del exif[274]
        original.save(path, pnginfo=extra, exif=exif)
        j = complete(
            client,
            submit(
                client,
                "cover-area",
                [path],
                left=25,
                top=25,
                right=75,
                bottom=75,
                color="#123456",
            ),
        )
        data = result(client, j)
        with Image.open(data) as im:
            im.load()
            assert im.crop(box).getcolors() == [(320 * 200, (18, 52, 86, 255))]
            assert im.getpixel((0, 0)) == original.getpixel((0, 0))
            assert not im.getexif() and not im.text and not im.getexif().get_ifd(34853)
            assert len(j["files"]) == 1
        outputs.append(data.getvalue())
    assert outputs[0] == outputs[1]


@pytest.mark.parametrize("effect", ["blur", "pixelate"])
def test_cover_effects(client, effect):  # noqa: F811
    im = process(client, "cover-area", [F / "sky.jpg"], effect=effect)
    assert im.size == (640, 400)
    assert im.tobytes() != Image.open(F / "sky.jpg").tobytes()


@pytest.mark.parametrize("fmt", ["png", "webp"])
def test_background(client, tmp_path, fmt):  # noqa: F811
    path = tmp_path / "scan.png"
    image = Image.new("RGBA", (5, 1))
    image.putdata(
        [
            (249, 249, 249, 255),
            (0, 0, 0, 255),
            (128, 128, 128, 255),
            (0, 255, 0, 255),
            (0, 0, 255, 70),
        ]
    )
    image.save(path)
    ink = process(client, "solid-background-remover", [path], mode="ink", format=fmt)
    assert ink.getpixel((0, 0))[3] == 0 and ink.getpixel((1, 0)) == (0, 0, 0, 255)
    assert 0 < ink.getpixel((2, 0))[3] < 255
    cut = process(
        client, "solid-background-remover", [path], color="#00ff00", format=fmt
    )
    assert cut.getpixel((3, 0))[3] == 0 and cut.getpixel((4, 0)) == (0, 0, 255, 70)
    white = process(client, "solid-background-remover", [path])
    assert white.getpixel((0, 0))[3] == 0


def test_watermark(client):  # noqa: F811
    source = F / "sky.jpg"
    before = Image.open(source).convert("RGBA")
    for files, kwargs in [
        ([source], {"text": "Sample"}),
        ([F / "tile.png", source], {"mark": "logo"}),
    ]:
        im = process(client, "image-watermark", files, **kwargs)
        assert im.size == before.size and im.tobytes() != before.tobytes()
        assert (
            im.crop((0, 0, 300, 400)).tobytes()
            == before.crop((0, 0, 300, 400)).tobytes()
        )


def test_icons(client):  # noqa: F811
    job = complete(client, submit(client, "favicon-set", [F / "tile.png"]))
    with ZipFile(result(client, job, 7)) as archive:
        assert len(archive.namelist()) == 7
        sizes = set()
        for name in archive.namelist():
            with Image.open(BytesIO(archive.read(name))) as im:
                im.load()
                if name.endswith(".ico"):
                    assert im.ico.sizes() == {(16, 16), (32, 32), (48, 48)}
                else:
                    assert im.format == "PNG" and im.width == im.height
                    assert im.getpixel((0, 0))[3] == 0
                    sizes.add(im.width)
        assert sizes == {16, 32, 48, 180, 192, 512}


@pytest.mark.parametrize(
    "layout,size",
    [("vertical", (40, 74)), ("horizontal", (74, 30)), ("grid", (84, 30))],
)
def test_stitch(client, tmp_path, layout, size):  # noqa: F811
    paths = [tmp_path / "z.png", tmp_path / "a.png"]
    for path, dimensions, colour in zip(paths, ((40, 30), (80, 80)), ("red", "blue")):
        Image.new("RGB", dimensions, colour).save(path)
    im = process(client, "image-stitcher", paths, layout=layout, spacing=4)
    assert im.size == size
    assert im.getpixel((1, 1)) == (255, 0, 0, 255)
    assert im.getpixel((20, 60) if layout == "vertical" else (60, 15)) == (
        0,
        0,
        255,
        255,
    )
    assert im.getpixel((1, 30) if layout == "vertical" else (40, 1))[3] == 0


def test_stitch_gps_and_limits(client, tmp_path):  # noqa: F811
    path = phone(tmp_path)
    for fit in ["pad", "crop"]:
        im = process(
            client, "image-stitcher", [path, F / "tile.png"], fit=fit, spacing=0
        )
        assert im.size == ((640 if fit == "pad" else 400), 1040)
        assert not im.getexif()
    from backend.handlers.images.image_stitcher import layout
    from backend.handlers.images.pipeline import check_size
    from backend.jobs.errors import BadInput

    size, _ = layout(
        [(8000, 6000)] * 3, {"layout": "vertical", "fit": "pad", "spacing": 0}
    )
    with pytest.raises(BadInput):
        check_size(size, {"pixels": 100_000_000})


def test_compress_mixed_formats(client, tmp_path):  # noqa: F811
    paths = [F / "tile.png", F / "sky.jpg", F / "tile.webp"]
    with Image.open(paths[0]) as source:
        for ext, fmt in [("avif", "AVIF"), ("heic", "HEIF")]:
            paths.append(tmp_path / ("sample." + ext))
            source.save(paths[-1], fmt)
    job = complete(
        client, submit(client, "image-converter", paths, operation="compress")
    )
    for i, fmt in enumerate(["PNG", "JPEG", "WEBP", "AVIF", "WEBP"]):
        with Image.open(result(client, job, i)) as im:
            im.load()
            assert im.format == fmt and im.size == (640, 400)
            if i == 0:
                assert (
                    im.convert("RGBA").tobytes()
                    == Image.open(paths[0]).convert("RGBA").tobytes()
                )


def test_rotated_48mp_compression(client, tmp_path):  # noqa: F811
    # Use the public system wallpaper rather than any personal photo.
    wallpaper = Path("/System/Library/Wallpapers/.default/DefaultAerial.jpg")
    photo = tmp_path / "phone.jpg"
    with (
        Image.open(wallpaper if wallpaper.is_file() else F / "sky.jpg") as sample,
        ImageOps.fit(sample.convert("RGB"), (8000, 6000)) as large,
    ):
        large.info.clear()
        orientation = Image.Exif()
        orientation[274] = 6
        large.save(photo, exif=orientation, quality=98)
    size = photo.stat().st_size
    job = complete(
        client,
        submit(
            client,
            "image-converter",
            [photo],
            operation="compress",
            compressionQuality=70,
        ),
    )
    with Image.open(result(client, job)) as after:
        after.load()
        assert after.size == (6000, 8000) and not after.getexif()
        assert after.format == "JPEG" and job["outputSizes"][0] < size
    assert photo.stat().st_size == size


def test_preview_invalid_inputs(client):  # noqa: F811
    url = "/api/preview/image-metadata"
    for data in [
        {"job": "missing"},
        {"job": "missing", "index": "abc"},
        {"image": "missing"},
    ]:
        assert client.post(url, data=data).status_code == 400
    for data in [b"", b"not an image", (F / "sky.jpg").read_bytes()[:250]]:
        response = client.post(url, files={"image": ("photo.jpg", data)})
        assert response.status_code == 400
        assert response.json()["detail"]
