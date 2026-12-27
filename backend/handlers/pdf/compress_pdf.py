import shutil
from pathlib import PurePath

from backend.handlers.files.common import original, size, unique

from .common import each, open_pdf, save, signed

LEVELS = {"light": (200, 85), "balanced": (150, 72), "strong": (96, 55)}


def run(paths, out, options, progress, limits, warn):
    used = set()

    def work(path):
        dpi, quality = LEVELS[options["level"]]
        name = unique(PurePath(original(path)).stem + "-compressed.pdf", used)
        with open_pdf(path, limits) as doc:
            broken = signed(doc)
            # Pictures only slightly above the target would lose quality for nothing.
            doc.rewrite_images(
                dpi_threshold=round(dpi * 1.2), dpi_target=dpi, quality=quality
            )
            save(doc, out / name, garbage=4, deflate_images=True, deflate_fonts=True)
        before = path.stat().st_size
        if (out / name).stat().st_size >= before:
            shutil.copyfile(path, out / name)
            warn(
                f"{original(path)} is already compact ({size(before)}). The copy is unchanged."
            )
        elif broken:
            warn(
                f"{original(path)} has a digital signature. It is no longer valid in the copy."
            )
        return [name]

    return each(paths, progress, warn, work)
