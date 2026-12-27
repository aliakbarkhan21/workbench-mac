from math import ceil

from PIL import Image, ImageOps

from backend.jobs.errors import BadInput

from .pipeline import (
    FORMATS,
    check_size,
    inspect,
    load,
    match_canvas,
    message,
    oriented,
    read_profile,
    save,
    setup,
)


def layout(sizes, opts):
    """Compute tile boxes first so excessive output sizes never allocate a canvas."""
    gap = opts["spacing"]
    fit = opts["fit"]
    axis = opts["layout"]
    measure = max if fit == "pad" else min
    w = measure(s[0] for s in sizes)
    h = measure(s[1] for s in sizes)
    boxes = []
    if axis == "grid":
        n = min(opts["columns"], len(sizes))
        rows = ceil(len(sizes) / n)
        for i in range(len(sizes)):
            boxes.append(((i % n) * (w + gap), (i // n) * (h + gap), w, h))
        return (n * (w + gap) - gap, rows * (h + gap) - gap), boxes
    vertical = axis == "vertical"
    cursor = 0
    for width, height in sizes:
        if vertical:
            length = max(1, round(height * w / width)) if fit == "fit" else height
            boxes.append((0, cursor, w, length))
        else:
            length = max(1, round(width * h / height)) if fit == "fit" else width
            boxes.append((cursor, 0, length, h))
        cursor += length + gap
    return ((w, cursor - gap) if vertical else (cursor - gap, h)), boxes


def paste(canvas, image, box, fit, profile):
    x, y, w, h = box
    tile = match_canvas(image, profile)
    if fit == "crop":
        tile = ImageOps.fit(tile, (w, h), method=Image.Resampling.LANCZOS)
    elif fit == "fit":
        factor = min(w / tile.width, h / tile.height)
        tile = tile.resize(
            (max(1, round(tile.width * factor)), max(1, round(tile.height * factor))),
            Image.Resampling.LANCZOS,
        )
    canvas.paste(tile, (x + (w - tile.width) // 2, y + (h - tile.height) // 2))


def run(paths, out, options, progress, limits, warn):
    setup(limits)
    valid = []
    sizes = []
    icc = None
    for path in paths:
        try:
            with Image.open(path, formats=FORMATS) as im:
                inspect(im, limits)
                if not valid:
                    profile = read_profile(im)
                    if profile and profile.profile.xcolor_space.strip() == "RGB":
                        icc = im.info["icc_profile"]
                sizes.append(oriented(im))
                valid.append(path)
        except Exception as exc:  # noqa: BLE001 - skip unreadable inputs across codecs
            warn(
                f"Skipped {path.name.split('_', 1)[-1]} ({path.stat().st_size:,} bytes). {message(exc, limits)}"
            )
    if len(valid) < 2:
        raise BadInput(
            "Choose at least two readable still images within the size limit."
        )
    size, boxes = layout(sizes, options)
    check_size(size, limits)
    name = "stitched." + ("jpg" if options["format"] == "jpeg" else options["format"])
    with Image.new("RGBA", size) as canvas:
        if icc:
            canvas.info["icc_profile"] = icc
        for i, (path, box) in enumerate(zip(valid, boxes)):
            try:
                with load(path, limits) as image:
                    paste(canvas, image, box, options["fit"], icc)
            except Exception as exc:
                raise BadInput(
                    f"{path.name.split('_', 1)[-1]}: {message(exc, limits)}"
                ) from exc
            progress(85 * (i + 1) / len(valid))
        try:
            save(canvas, out / name, options, valid[0])
        except Exception as exc:
            raise BadInput(
                "Unable to encode this canvas. Reduce its dimensions or choose PNG."
            ) from exc
    return [name]
