from collections import defaultdict

from .common import original, plural, report, spreadsheet
from .common import size as size_text
from .file_checksums import digest

COLUMNS = [{"label": "Set", "kind": "count"}, {"label": "File"}, {"label": "Size", "kind": "size"}]


def run(paths, out, options, progress, limits, warn):
    sizes = defaultdict(list)
    for path in paths:
        sizes[path.stat().st_size].append(path)
    # Files with a unique size can't have a twin, so their content is never read.
    candidates = {size: found for size, found in sizes.items() if len(found) > 1}
    total = sum(size * len(found) for size, found in candidates.items())
    done = 0
    sets = []

    def step(size):
        nonlocal done
        done += size
        progress(95 * done / total)

    for size, found in candidates.items():
        same = defaultdict(list)
        for path in found:
            same[digest(path, "sha256", step)].append(path)
        sets += [(size, group) for group in same.values() if len(group) > 1]
    sets.sort(key=lambda s: s[0] * (len(s[1]) - 1), reverse=True)
    rows = [
        (number, original(path), size)
        for number, (size, group) in enumerate(sets, 1)
        for path in group
    ]
    extra = sum(size * (len(group) - 1) for size, group in sets)
    note = (
        f"{plural(len(sets), 'set')} of identical files. The extra copies take up {size_text(extra)}."
        if sets
        else f"No duplicates among {plural(len(paths), 'file')}."
    )
    report(out, note, COLUMNS, rows)
    spreadsheet(out / "duplicates.csv", COLUMNS, rows)
    return ["duplicates.csv"]
