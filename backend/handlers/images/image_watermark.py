import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from backend.jobs.errors import BadInput

from .pipeline import background_in, batch, load, match_canvas, read_profile, setup

FONTS = (
    Path("/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
    Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts/arialbd.ttf",
)


def lettering(text, color):
    if not text.strip():
        raise BadInput("Enter watermark text or choose a logo.")
    size = 160
    path = next((p for p in FONTS if p.exists()), None)
    font = (
        ImageFont.truetype(str(path), size)
        if path
        else ImageFont.load_default(size=size)
    )
    l, t, r, b = font.getbbox(text)
    image = Image.new("RGBA", (max(1, r - l), max(1, b - t)))
    ImageDraw.Draw(image).text((-l, -t), text, fill=color, font=font)
    return image


def run(paths, out, options, progress, limits, warn):
    setup(limits)
    logo = None
    if options["mark"] == "logo":
        if len(paths) < 2 or not paths[0].name.startswith("000_"):
            raise BadInput("Add the logo first, followed by at least one photo.")
        try:
            logo = load(paths[0], limits)
            logo.thumbnail((4096, 4096))
        except Exception as exc:
            raise BadInput(
                "Check the first file. Choose a readable still image as the logo."
            ) from exc
        paths = paths[1:]

    def apply(image, opts, limits):
        width = max(1, round(image.width * opts["scale"] / 100))
        if logo is None:
            color = options["color"]
            if profile := read_profile(image):
                color = background_in(profile, color)
            mark = lettering(opts["text"], color)
        else:
            mark = match_canvas(logo, image.info.get("icc_profile"))
        factor = min(width / mark.width, 0.9 * image.height / mark.height)
        mark = mark.convert("RGBA").resize(
            (max(1, round(mark.width * factor)), max(1, round(mark.height * factor))),
            Image.Resampling.LANCZOS,
        )
        mark.putalpha(mark.getchannel("A").point(lambda x: x * opts["opacity"] / 100))
        pos = opts["position"]
        pad = round(min(image.size) * 0.035)

        def offset(space, near):
            return (
                space // 2 if pos == "centre" else pad if near in pos else space - pad
            )

        canvas = image.convert("RGBA")
        canvas.alpha_composite(
            mark,
            (
                offset(image.width - mark.width, "left"),
                offset(image.height - mark.height, "top"),
            ),
        )
        return canvas

    try:
        return batch(apply, "-marked")(paths, out, options, progress, limits, warn)
    finally:
        if logo:
            logo.close()
