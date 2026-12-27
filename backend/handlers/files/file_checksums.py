import hashlib
import re
import zlib

from backend.jobs.errors import BadInput

from .common import BLOCK, original, plural, report

NAMES = {
    "sha256": ("SHA-256", 64),
    "sha512": ("SHA-512", 128),
    "sha1": ("SHA-1", 40),
    "md5": ("MD5", 32),
    "crc32": ("CRC32", 8),
}


class Crc32:
    def __init__(self):
        self.value = 0

    def update(self, block):
        self.value = zlib.crc32(block, self.value)

    def hexdigest(self):
        return f"{self.value:08x}"


def digest(path, algorithm, step=lambda size: None):
    state = (
        Crc32()
        if algorithm == "crc32"
        else hashlib.new(algorithm, usedforsecurity=False)
    )
    with path.open("rb") as f:
        while block := f.read(BLOCK):
            state.update(block)
            step(len(block))
    return state.hexdigest()


def expectation(text, algorithm):
    value = re.sub(r"\s", "", text).lower()
    if not value:
        return ""
    label, length = NAMES[algorithm]
    if not re.fullmatch(r"[0-9a-f]+", value):
        raise BadInput("Enter the expected checksum as hexadecimal characters only.")
    if len(value) != length:
        other = next((n for n, size in NAMES.values() if size == len(value)), None)
        raise BadInput(
            f"The expected checksum looks like {other}. Choose {other} as the algorithm."
            if other
            else f"A {label} checksum has {length} characters. The expected one has {len(value)}."
        )
    return value


def run(paths, out, options, progress, limits, warn):
    algorithm = options["algorithm"]
    label, _ = NAMES[algorithm]
    expected = expectation(options["expected"], algorithm)
    total = sum(p.stat().st_size for p in paths)
    done = 0

    def step(size):
        nonlocal done
        done += size
        progress(95 * done / total)

    rows = [(original(p), digest(p, algorithm, step)) for p in paths]
    columns = [{"label": "File"}, {"label": label, "kind": "code"}]
    note = f"{plural(len(rows), 'file')} checked."
    if expected:
        found = sum(value == expected for _, value in rows)
        columns.append({"label": "Result"})
        note = (
            f"{found:,} of {plural(len(rows), 'file')} matches the expected checksum."
            if found
            else "No file matches the expected checksum."
        )
        shown = [(*r, "Match" if r[1] == expected else "No match") for r in rows]
    else:
        shown = rows
    report(out, note, columns, shown)
    # The layout shasum and similar tools read back.
    name = f"checksums-{algorithm}.txt"
    text = "".join(f"{value}  {file}\n" for file, value in rows)
    # Checksum programs refuse Windows line endings.
    (out / name).write_text(text, encoding="utf-8", newline="\n")
    return [name]
