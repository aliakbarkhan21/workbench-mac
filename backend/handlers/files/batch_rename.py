import os
import re
import unicodedata
from pathlib import PurePath

from backend.core.names import clean
from backend.jobs.errors import BadInput

from .common import original, plural, report, unique


def title(text):
    # str.title would turn "it's" into "It'S".
    return re.sub(
        r"[^\W\d_]+(['’][^\W\d_]+)*",
        lambda m: m[0][0].upper() + m[0][1:].lower(),
        text,
    )


CASES = {"keep": str, "lower": str.lower, "upper": str.upper, "title": title}


def renamed(name, position, options):
    # macOS may store é as two characters. Join them so Find matches what is typed.
    path = PurePath(unicodedata.normalize("NFC", name))
    stem = options["name"].strip() or path.stem
    if options["find"]:
        find = unicodedata.normalize("NFC", options["find"])
        stem = stem.replace(find, options["replace"])
    stem = CASES[options["case"]](stem)
    stem = options["prefix"] + stem + options["suffix"]
    if not stem.strip(" ."):
        raise BadInput(f"These rules leave {name} without a name. Add some text.")
    if options["number"] != "none":
        number = str(options["start"] + position).zfill(options["digits"])
        stem = (
            f"{number}-{stem}" if options["number"] == "before" else f"{stem}-{number}"
        )
    return clean(
        re.sub(r"[/\\:]", "-", stem + CASES[options["extension"]](path.suffix))
    )


def plan(names, options):
    used = set()
    rows = []
    for i, name in enumerate(names):
        wanted = renamed(name, i, options)
        final = unique(wanted, used)
        rows.append({"name": final, "repeated": final != wanted})
    return {"names": rows}


def run(paths, out, options, progress, limits, warn):
    names = [original(p) for p in paths]
    results = [row["name"] for row in plan(names, options)["names"]]
    for i, (path, name) in enumerate(zip(paths, results)):
        # A second link to the uploaded copy. The file you picked is never touched.
        os.link(path, out / name)
        progress(60 * (i + 1) / len(paths))
    changed = sum(a != b for a, b in zip(names, results))
    report(
        out,
        f"{plural(changed, 'copy', 'copies')} renamed.",
        [{"label": "Original"}, {"label": "Copy"}],
        zip(names, results),
    )
    return results
