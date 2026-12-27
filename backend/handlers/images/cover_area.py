from PIL import Image, ImageFilter

from .image_cropper import bounds
from .pipeline import background_in, batch, read_profile


def cover(image, options, limits):
    box = bounds(image, options)
    if options["effect"] == "solid":
        color = options["color"]
        if profile := read_profile(image):
            color = background_in(profile, color)
        # Direct replacement, including alpha. Never composite with the old pixels.
        image.paste(color, box)
    else:
        strength = options["strength"]
        part = image.crop(box)
        if options["effect"] == "blur":
            part = part.filter(ImageFilter.GaussianBlur(strength))
        else:
            small = (max(1, part.width // strength), max(1, part.height // strength))
            part = part.resize(small, Image.Resampling.BOX).resize(
                part.size, Image.Resampling.NEAREST
            )
        image.paste(part, box)
    return image


run = batch(cover, "-covered")
