"""Stream a local preview upload or hold a result while an isolated reader opens it."""

import asyncio
import json
import sys
from pathlib import Path

from fastapi import HTTPException
from starlette.datastructures import UploadFile

from backend.core.names import clean
from backend.core.registry import modules, root, tools, validate_options

from .errors import BadInput
from .uploads import uploads


async def names(runner, request, tool, manifest):
    """Preview from filenames alone, so changing an option never uploads the files again."""
    async with uploads(request, runner.base, 1) as form:
        try:
            data = json.loads(form["data"])
            found, options = data["names"], data["options"]
        except (KeyError, TypeError, ValueError):
            raise HTTPException(400, "Invalid preview request.")
    if (
        not isinstance(found, list)
        or not 0 < len(found) <= manifest["limits"]["files"]
        or not all(isinstance(n, str) for n in found)
    ):
        raise HTTPException(
            400, f"Choose up to {manifest['limits']['files']} files at a time."
        )
    validate_options(manifest, options)
    try:
        return modules[tool].plan([clean(n) for n in found], options)
    except BadInput as exc:
        raise HTTPException(400, str(exc)) from exc


async def preview(runner, request, tool):
    manifest = tools.get(tool)
    kind = manifest and manifest["input"].get("preview")
    images = manifest and manifest["category"] == "images"
    if not images and not kind:
        raise HTTPException(400, "Choose a tool with a preview.")
    limits = manifest["limits"]
    if kind == "names":
        return await names(runner, request, tool, manifest)
    noun = "image" if images else "file"
    async with uploads(request, runner.base, 1) as form:
        job = form.get("job")
        if job:
            index = form.get("index")
            if (
                not isinstance(job, str)
                or not isinstance(index, str)
                or not index.isdecimal()
                or len(index) > 8
            ):
                raise HTTPException(400, f"Choose an available {noun} result.")
            path = runner.result(job, int(index))
            name = path.name
            if path.stat().st_size > limits["fileBytes"]:
                raise HTTPException(400, f"Choose a smaller {noun} result to preview.")
            runner.readers[job] = runner.readers.get(job, 0) + 1
        else:
            upload = form.get(noun)
            if not isinstance(upload, UploadFile) or not upload.size:
                raise HTTPException(
                    400, f"Choose a non-empty {noun} within the file size limit."
                )
            if upload.size > limits["fileBytes"]:
                raise HTTPException(
                    400,
                    f"{clean(upload.filename or noun.title())} ({upload.size:,} bytes) exceeds the {limits['fileBytes']:,} byte limit. Choose a smaller {noun}.",
                )
            path = Path(upload.file.name)
            name = clean(upload.filename or "file")
        try:
            async with runner.slots:
                process = await asyncio.create_subprocess_exec(
                    sys.executable,
                    "-m",
                    "backend.handlers.images.preview"
                    if images
                    else "backend.jobs.browse",
                    cwd=root,
                    stdin=asyncio.subprocess.PIPE,
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.DEVNULL,
                )
                try:
                    data = json.dumps(
                        {
                            "tool": tool,
                            "path": str(path),
                            "name": name,
                            "limits": limits,
                        }
                    ).encode()
                    response, _ = await asyncio.wait_for(process.communicate(data), 45)
                    result = json.loads(response)
                except (ValueError, TimeoutError):
                    raise HTTPException(
                        400,
                        "Could not preview this file. Try a smaller still image."
                        if images
                        else "Could not preview this file. It may be damaged or too large.",
                    )
                finally:
                    if process.returncode is None:
                        process.kill()
                        await process.wait()
                if "detail" in result:
                    raise HTTPException(400, result["detail"])
                return result
        finally:
            if job:
                runner.readers[job] -= 1
