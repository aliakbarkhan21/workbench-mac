from .pipeline import batch


def same_format(image, options):
    # HEIC is input-only. Use WebP to retain alpha and avoid a JPEG fallback.
    return "webp" if image.format == "HEIF" else image.format.lower()


def unchanged(image, options, limits):
    return image


convert = batch(unchanged)
compress = batch(unchanged, "-compressed", output_format=same_format)


def run(paths, out, options, progress, limits, warn):
    if options.get("operation") == "compress":
        settings = {**options, "quality": options.get("compressionQuality", 78)}
        return compress(paths, out, settings, progress, limits, warn)
    return convert(paths, out, options, progress, limits, warn)
