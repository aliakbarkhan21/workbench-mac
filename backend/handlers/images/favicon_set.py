from PIL import Image, ImageOps

from backend.jobs.errors import BadInput

from .pipeline import load, message, save, setup


def run(paths, out, options, progress, limits, warn):
    setup(limits)
    names = []
    try:
        with load(paths[0], limits) as original:
            if options["fit"] == "crop":
                square = ImageOps.fit(
                    original, (512, 512), method=Image.Resampling.LANCZOS
                )
            else:
                scale = 512 / max(original.size)
                inner = original.resize(
                    tuple(max(1, round(d * scale)) for d in original.size),
                    Image.Resampling.LANCZOS,
                )
                square = Image.new("RGBA", (512, 512))
                square.paste(
                    inner, ((512 - inner.width) // 2, (512 - inner.height) // 2)
                )
            if icc := original.info.get("icc_profile"):
                square.info["icc_profile"] = icc
        for index, side in enumerate((512, 192, 180, 48, 32, 16)):
            name = "apple-touch-icon.png" if side == 180 else f"icon-{side}.png"
            with square.resize((side, side), Image.Resampling.LANCZOS) as sample:
                save(sample, out / name, options, paths[0])
            names.append(name)
            progress((index + 1) * 14)
        square.save(
            out / "favicon.ico",
            sizes=[(size, size) for size in (16, 32, 48)],
            icc_profile=square.info.get("icc_profile"),
        )
        return [*names, "favicon.ico"]
    except Exception as exc:
        raise BadInput(message(exc, limits)) from exc
