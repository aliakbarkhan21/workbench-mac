from PIL import Image, ImageOps

from .pipeline import batch, check_size


def resize(im, options, limits):
    w, h = im.size
    size = options["size"]
    if size in ("width", "height", "percent"):
        factor = {
            "width": options["width"] / w,
            "height": options["height"] / h,
            "percent": options["percent"] / 100,
        }[size]
        target = max(1, round(w * factor)), max(1, round(h * factor))
        fit = "stretch"
    else:
        target = (
            (options["width"], options["height"])
            if size == "custom"
            else tuple(map(int, size.split("x")))
        )
        fit = options["fit"]
    check_size(target, limits)
    method = Image.Resampling.LANCZOS
    if fit == "crop":
        return ImageOps.fit(im, target, method=method)
    if fit in ("pad", "inside"):
        factor = min(target[0] / w, target[1] / h)
        content = im.resize(
            (max(1, round(w * factor)), max(1, round(h * factor))), method
        )
        if fit == "inside":
            return content
        result = Image.new("RGBA", target)
        result.paste(
            content,
            ((target[0] - content.width) // 2, (target[1] - content.height) // 2),
        )
        return result
    return im.resize(target, method)


run = batch(resize, "-resized")
