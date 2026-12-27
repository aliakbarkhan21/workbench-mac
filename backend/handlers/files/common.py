import csv
import json
from pathlib import PurePath

BLOCK = 1024 * 1024


def original(path):
    return path.name.split("_", 1)[1]


def plural(count, noun, many=None):
    return f"{count:,} {noun if count == 1 else many or noun + 's'}"


def size(count):
    for unit, scale in (("GB", 1e9), ("MB", 1e6), ("KB", 1e3)):
        if count >= scale:
            return f"{count / scale:.1f}".removesuffix(".0") + " " + unit
    return plural(count, "byte")


def unique(name, used):
    """Number a repeated name. Mac and Windows folders treat upper and lower case as equal."""
    path = PurePath(name)
    n = 0
    while name.casefold() in used:
        n += 1
        name = str(path.with_name(f"{path.stem} ({n}){path.suffix}"))
    used.add(name.casefold())
    return name


def report(out, note, columns, rows):
    """Save the table shown on the tool page. It sits beside the results, not in them."""
    table = {
        "note": note,
        "columns": columns,
        "rows": [{"cells": list(row)} for row in rows],
    }
    (out.parent / "report.json").write_text(json.dumps(table))


def spreadsheet(path, columns, rows):
    def safe(value):
        # Spreadsheets run cells that start with these characters as formulas.
        text = str(value)
        return "'" + text if text.startswith(("=", "+", "-", "@")) else text

    with path.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow([c["label"] for c in columns])
        writer.writerows([safe(value) for value in row] for row in rows)
