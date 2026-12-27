import re
import warnings
from io import BytesIO

from PIL import Image, ImageCms, ImageOps

from backend.jobs.errors import BadInput

SRGB = ImageCms.createProfile("sRGB")


def read_profile(im):
    """Return the embedded colour profile, or None if missing or unreadable."""
    try:
        return ImageCms.ImageCmsProfile(BytesIO(im.info["icc_profile"]))
    except (KeyError, TypeError, OSError, ImageCms.PyCMSError):
        return None


def match_profile(im):
    """Return the image and the profile bytes to embed in the RGB output.

    RGB profiles are kept. Grey and CMYK profiles can't describe RGB pixels, so
    those images are converted to sRGB, which needs no profile.
    """
    profile = read_profile(im)
    space = profile.profile.xcolor_space.strip() if profile else None
    if space == "RGB" and im.mode != "CMYK":
        return im, im.info["icc_profile"]
    if space == "GRAY" and im.mode in ("1", "L", "LA"):
        rgb = to_srgb(im.convert("L"), profile)
        if im.has_transparency_data:
            rgb.putalpha(im.convert("RGBA").getchannel("A"))
        return rgb, None
    if space == "CMYK" and im.mode == "CMYK":
        return to_srgb(im, profile), None
    return im, None


def to_srgb(im, profile):
    try:
        return ImageCms.profileToProfile(im, profile, SRGB, outputMode="RGB")
    except ImageCms.PyCMSError:
        return im.convert("RGB")


def background_in(profile, color):
    """Return an sRGB colour as pixel values in the given RGB profile."""
    with Image.new("RGB", (1, 1), color) as pixel:
        try:
            pixel = ImageCms.profileToProfile(pixel, SRGB, profile)
        except ImageCms.PyCMSError:
            pass
        return pixel.getpixel((0, 0))


FORMATS = ["JPEG", "PNG", "WEBP", "AVIF", "HEIF"]


def setup(limits):
    from pillow_heif import register_heif_opener

    register_heif_opener(
        thumbnails=False, depth_images=False, allow_incorrect_headers=False
    )
    Image.MAX_IMAGE_PIXELS = limits["pixels"]
    warnings.simplefilter("error", Image.DecompressionBombWarning)


def check_size(size, limits):
    w, h = size
    if min(w, h) <= 0 or w * h > limits["pixels"]:
        raise BadInput(
            f"{w:,} × {h:,} pixels exceeds the limit of {limits['pixels'] / 1e6:g} megapixels. Choose a smaller size."
        )


def inspect(im, limits):
    check_size(im.size, limits)
    if getattr(im, "n_frames", 1) > 1:
        raise BadInput("Choose a still image. Multiple frames are unsupported.")


def oriented(im):
    if im.getexif().get(274) in (5, 6, 7, 8):
        return im.height, im.width
    return im.size


def load(path, limits):
    with Image.open(path, formats=FORMATS) as im:
        inspect(im, limits)
        if im.format == "PNG":
            im.verify()
    with Image.open(path, formats=FORMATS) as im:
        ImageOps.exif_transpose(im, in_place=True)
        image, icc = match_profile(im)
        pixels = image.convert("RGBA" if image.has_transparency_data else "RGB")
        # No inherited EXIF, XMP, comments, embedded thumbnails or untrusted text.
        pixels.info.clear()
        pixels.format = im.format
        if icc:
            pixels.info["icc_profile"] = icc
        return pixels


def location(path):
    # Rebuild only the explicitly requested GPS IFD, never reuse the raw EXIF.
    with Image.open(path, formats=FORMATS) as im:
        coords = im.getexif().get_ifd(34853)
        if coords:
            exif = Image.Exif()
            exif[34853] = coords
            return exif.tobytes()


def save(im, target, options, source=None):
    fmt = target.suffix.lower()
    kwargs = {}
    if icc := im.info.get("icc_profile"):
        kwargs["icc_profile"] = icc
    if source and not options.get("removeLocation", True) and (gps := location(source)):
        kwargs["exif"] = gps
    if fmt == ".png":
        kwargs["compress_level"] = 9
    else:
        kwargs["quality"] = options.get("quality", 92)
    if fmt == ".avif":
        kwargs.update(speed=6, max_threads=2, subsampling="4:4:4")
    if fmt == ".webp" and options.get("lossless"):
        kwargs["lossless"] = True
    if fmt == ".jpg":
        kwargs.update(optimize=True)
        if im.has_transparency_data:
            bg = options["background"]
            if "icc_profile" in kwargs:
                bg = background_in(read_profile(im), bg)
            with Image.new("RGB", im.size, bg) as flat:
                flat.paste(im, mask=im.getchannel("A"))
                flat.save(target, **kwargs)
                return
    im.save(target, **kwargs)


def message(exc, limits):
    if isinstance(exc, BadInput):
        return str(exc)
    if isinstance(exc, (Image.DecompressionBombWarning, Image.DecompressionBombError)):
        m = re.search(r"([0-9]+) pixels", str(exc))
        return (
            f"{int(m[1]):,} pixels " if m else "Image "
        ) + f"exceeds {limits['pixels'] / 1e6:g} megapixels. Resize the image first."
    return "Unsupported or damaged image, or encoding failed. Choose a valid still JPEG, PNG, WebP, HEIC or AVIF within the format’s size limits."


def batch(transform, suffix="", *, lossless=False, output_format=None):
    def run(paths, out, options, progress, limits, warn):
        setup(limits)
        names = []
        for i, path in enumerate(paths):
            original = path.name.split("_", 1)[-1]
            stem = (path.stem.split("_", 1)[-1] or "image") + suffix
            target = None
            try:
                with load(path, limits) as source:
                    fmt = (
                        output_format(source, options)
                        if output_format
                        else options.get("format", "png")
                    )
                    ext = "jpg" if fmt == "jpeg" else fmt
                    name = f"{stem}.{ext}"
                    n = 1
                    while (out / name).exists():
                        name = f"{stem} ({n}).{ext}"
                        n += 1
                    target = out / name
                    processed = transform(source, options, limits)
                    try:
                        check_size(processed.size, limits)
                        if icc := source.info.get("icc_profile"):
                            processed.info["icc_profile"] = icc
                        save(
                            processed,
                            target,
                            {**options, "lossless": lossless},
                            path,
                        )
                    finally:
                        if processed is not source:
                            processed.close()
                names.append(name)
            except Exception as exc:
                if target is not None:
                    target.unlink(missing_ok=True)
                reason = f"{original} ({path.stat().st_size:,} bytes). {message(exc, limits)}"
                if not warn or len(paths) == 1:
                    raise BadInput(reason) from exc
                warn("Skipped " + reason)
            progress(95 * (i + 1) / len(paths))
        if not names:
            raise BadInput("No images processed. Review the skipped files.")
        return names

    return run


def match_canvas(image, target_icc):
    """For a composite, map each source into the canvas RGB space once."""
    if image.info.get("icc_profile") == target_icc:
        return image
    source = read_profile(image) or SRGB
    dest = ImageCms.ImageCmsProfile(BytesIO(target_icc)) if target_icc else SRGB
    rgb = ImageCms.profileToProfile(
        image.convert("RGB"), source, dest, outputMode="RGB"
    )
    if image.has_transparency_data:
        rgb.putalpha(image.getchannel("A"))
    return rgb
