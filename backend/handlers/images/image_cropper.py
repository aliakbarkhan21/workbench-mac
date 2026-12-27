import math

from backend.jobs.errors import BadInput

from .pipeline import batch


def bounds(image, options):
    # Round outwards so every touched pixel is included, also for Cover Area.
    x, y, r, b = (options[key] for key in ("left", "top", "right", "bottom"))
    if not (0 <= x < r <= 100 and 0 <= y < b <= 100):
        raise BadInput(
            "Drag a rectangle with the right and bottom edges beyond the left and top."
        )
    return (
        math.floor(image.width * x / 100),
        math.floor(image.height * y / 100),
        math.ceil(image.width * r / 100),
        math.ceil(image.height * b / 100),
    )


def crop(image, options, limits):
    return image.crop(bounds(image, options))


run = batch(crop, "-cropped")
