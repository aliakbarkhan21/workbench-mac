from PIL import ImageOps

from .pipeline import batch


def turn(image, options, limits):
    if degrees := int(options["turn"]):
        image = image.rotate(-degrees, expand=True)
    if options["horizontal"]:
        image = ImageOps.mirror(image)
    if options["vertical"]:
        image = ImageOps.flip(image)
    return image


run = batch(turn, "-rotated")
