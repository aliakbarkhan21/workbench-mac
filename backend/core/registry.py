import json
from importlib import import_module
from pathlib import Path

from fastapi import HTTPException
from jsonschema import Draft202012Validator

root = Path(__file__).resolve().parents[2]
folder = root / "manifests"
schema = Draft202012Validator(
    json.loads((folder / "schema.json").read_text(encoding="utf-8"))
)
defaults = json.loads((root / "backend/limits.json").read_text(encoding="utf-8"))
tools = {}
handlers = {}
modules = {}
for file in sorted(folder.glob("*/*.json")):
    m = json.loads(file.read_text(encoding="utf-8"))
    m["limits"] = defaults | m.get("limits", {})
    schema.validate(m)
    Draft202012Validator.check_schema(m["options"])
    key = m["id"]
    cat = m["category"]
    if key in tools or key != file.stem or cat != file.parent.name:
        raise ValueError(f"Invalid tool path: {file}")
    if m["runsIn"] == "server":
        modules[key] = import_module(f"backend.handlers.{cat}.{key.replace('-', '_')}")
        handlers[key] = modules[key].run
    elif not (root / f"frontend/src/handlers/{cat}/{key}.ts").is_file():
        raise ValueError(f"Missing browser handler: {key}")
    tools[key] = m


def validate_options(m, opts):
    if not Draft202012Validator(m["options"]).is_valid(opts):
        raise HTTPException(400, "Check the selected options.")
