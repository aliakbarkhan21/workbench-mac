from PIL import Image, ImageChops, ImageColor

from .pipeline import background_in, batch, read_profile


def remove(image, options, limits):
    threshold = options["tolerance"]
    ink = options["mode"] == "ink"
    if ink:
        # Recover stroke opacity from paper brightness. Black RGB prevents white fringes.
        distance = ImageChops.invert(image.convert("L"))
        span = 255 - threshold
    else:
        color = options["color"]
        profile = read_profile(image)
        target = background_in(profile, color) if profile else ImageColor.getrgb(color)
        distance = Image.new("L", image.size)
        for channel, value in zip("RGB", target):
            delta = image.getchannel(channel).point(
                [abs(x - value) for x in range(256)]
            )
            distance = ImageChops.lighter(distance, delta)
        span = max(1, options["feather"])
    mask = distance.point(
        [max(0, min(255, round((x - threshold) * 255 / span))) for x in range(256)]
    )
    if image.mode == "RGBA":
        mask = ImageChops.multiply(image.getchannel("A"), mask)
    output = Image.new("RGBA", image.size) if ink else image.convert("RGBA")
    output.putalpha(mask)
    return output


run = batch(remove, "-transparent", lossless=True)
