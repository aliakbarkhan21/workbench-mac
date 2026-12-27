from io import BytesIO

import pytest
from PIL import Image, ImageChops, ImageCms, ImageStat
from test_files import F, client, complete, result, submit  # noqa: F401

SRGB = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB"))
FORMATS = ["jpeg", "webp", "png", "avif"]


def displayed(im):
    """Lab colours a colour-managed viewer shows. No profile means sRGB."""
    icc = im.info.get("icc_profile")
    if not icc:
        im = im.convert("RGB")
    profile = ImageCms.ImageCmsProfile(BytesIO(icc)) if icc else SRGB
    assert profile.profile.xcolor_space.strip() == {"L": "GRAY"}.get(im.mode, im.mode)
    lab = ImageCms.createProfile("LAB")
    im = ImageCms.profileToProfile(im, profile, lab, outputMode="LAB")
    # Pillow's split() already biases signed a/b to 128. Compare these
    # bytes directly so -1 and 0 differ by one unit, not 255.
    return Image.merge("RGB", im.split())


def convert(client, path, **options):  # noqa: F811
    job = complete(client, submit(client, "image-converter", [path], **options))
    im = Image.open(result(client, job))
    im.load()
    return im


def assert_same_colors(before, after):
    """Compare patch centres, away from compression artefacts at the edges."""
    for x in range(0, 180, 60):
        for y in range(0, 120, 60):
            box = (x + 20, y + 20, x + 40, y + 40)
            diff = ImageChops.difference(before.crop(box), after.crop(box))
            assert max(ImageStat.Stat(diff).mean) < 4, (x, y)


@pytest.mark.parametrize("fmt", FORMATS)
@pytest.mark.parametrize(
    "name", ["wide-gamut.jpg", "gray-profile.png", "cmyk-profile.jpg"]
)
def test_colors_survive_conversion(client, name, fmt):  # noqa: F811
    after = convert(client, F / name, format=fmt, quality=95)
    with Image.open(F / name) as before:
        assert_same_colors(displayed(before), displayed(after.convert("RGB")))


@pytest.mark.parametrize("fmt", FORMATS)
def test_wide_gamut_profile_is_kept(client, fmt):  # noqa: F811
    after = convert(client, F / "wide-gamut.jpg", format=fmt)
    with Image.open(F / "wide-gamut.jpg") as before:
        assert after.info.get("icc_profile") == before.info["icc_profile"]


@pytest.mark.parametrize("fmt", FORMATS)
def test_image_without_profile_gains_none(client, fmt):  # noqa: F811
    after = convert(client, F / "sky.jpg", format=fmt, quality=95)
    assert not after.info.get("icc_profile")
    with Image.open(F / "sky.jpg") as before:
        diff = ImageChops.difference(before.convert("RGB"), after.convert("RGB"))
    assert max(ImageStat.Stat(diff).mean) < 2


def test_flattened_transparency_keeps_colors_and_background(client):  # noqa: F811
    source = F / "wide-gamut-alpha.png"
    after = convert(client, source, format="jpeg", quality=95, background="#c83232")
    with Image.open(source) as im:
        icc = im.info["icc_profile"]
        expected = ImageCms.profileToProfile(
            Image.new("RGB", im.size, "#c83232"),
            SRGB,
            ImageCms.ImageCmsProfile(BytesIO(icc)),
        )
        expected.paste(im, mask=im)
        expected.info["icc_profile"] = icc
    assert_same_colors(displayed(expected), displayed(after))


@pytest.mark.parametrize("fmt", FORMATS)
def test_unreadable_profile_is_dropped(client, tmp_path, fmt):  # noqa: F811
    path = tmp_path / "broken-profile.png"
    with Image.open(F / "tile.png") as im:
        im.save(path, icc_profile=b"not a colour profile" * 10)
    assert not convert(client, path, format=fmt).info.get("icc_profile")


@pytest.mark.parametrize("fmt", FORMATS)
def test_transparent_grey_keeps_its_transparency(client, tmp_path, fmt):  # noqa: F811
    path = tmp_path / "transparent-grey.png"
    with Image.open(F / "gray-profile.png") as im:
        im.save(path, transparency=0, icc_profile=im.info["icc_profile"])
    after = convert(client, path, format=fmt, quality=95, background="#c83232")
    if fmt == "jpeg":
        assert abs(after.getpixel((30, 30))[0] - 200) < 5
        assert min(after.getpixel((150, 90))) > 250
    else:
        assert after.getpixel((30, 30))[3] == 0
        assert after.getpixel((150, 90)) == (255, 255, 255, 255)
