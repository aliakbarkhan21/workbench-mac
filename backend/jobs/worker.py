"""One isolated invocation. Arguments and secrets arrive on stdin only."""

import json
import sys
from pathlib import Path
from zipfile import ZipFile

from backend.core.registry import handlers
from backend.jobs.errors import BadInput, SafeError


def progress(n):
    print(json.dumps({"progress": min(99, int(n))}), flush=True)


def warn(message):
    print(json.dumps({"warning": message}), flush=True)


def execute():
    data = json.load(sys.stdin)
    root = Path(data["root"])
    out = root / "results"
    out.mkdir()
    paths = list((root / "inputs").iterdir())
    paths.sort()
    try:
        results = handlers[data["tool"]](
            paths,
            out,
            data["options"],
            progress,
            data["limits"],
            warn if not data["secret"] else None,
        )
        if len(results) > 1:
            taken = {name.casefold() for name in results}
            bundle = "batch.zip"
            while bundle in taken:
                bundle = "all-" + bundle
            with ZipFile(out / bundle, "w", strict_timestamps=False) as z:
                for name in results:
                    z.write(out / name, name)
            results.append(bundle)
            print(json.dumps({"bundle": len(results) - 1}))
        print(json.dumps({"names": results}))
    except BadInput as e:
        print(
            json.dumps(
                {
                    "error": str(e)
                    if not data["secret"] or isinstance(e, SafeError)
                    else "Check the file and secret options."
                }
            )
        )
    except Exception:  # noqa: BLE001 - keep engine errors and private data out of responses
        print(
            json.dumps(
                {
                    "error": "Processing failed. Check file integrity and available disk space."
                }
            )
        )


if __name__ == "__main__":
    execute()
