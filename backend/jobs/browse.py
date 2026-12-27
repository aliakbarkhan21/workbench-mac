"""List what a file contains in an isolated process, before anything is unpacked."""

import json
import sys
from pathlib import Path

from backend.core.registry import modules
from backend.jobs.errors import BadInput

if __name__ == "__main__":
    data = json.load(sys.stdin)
    try:
        answer = modules[data["tool"]].browse(
            Path(data["path"]), data["name"], data["limits"]
        )
    except BadInput as exc:
        answer = {"detail": str(exc)}
    print(json.dumps(answer))
