from contextlib import asynccontextmanager
from tempfile import NamedTemporaryFile, TemporaryDirectory

from fastapi import HTTPException
from starlette.formparsers import MultiPartException, MultiPartParser


class DiskParser(MultiPartParser):
    """Keep Starlette's incremental multipart decoding, write each file directly to disk."""

    def __init__(self, request, directory, count):
        super().__init__(
            request.headers,
            request.stream(),
            max_files=count,
            max_fields=4,
            max_part_size=1024**2,
        )
        self.directory = directory

    def on_headers_finished(self):
        super().on_headers_finished()
        upload = self._current_part.file
        if upload:
            upload.file.close()
            upload.file = NamedTemporaryFile(dir=self.directory, delete=False)  # noqa: SIM115 - FormData owns the stream until close
            self._files_to_close_on_error[-1] = upload.file


@asynccontextmanager
async def uploads(request, base, count):
    if request.headers.get("content-type", "").startswith(
        "application/x-www-form-urlencoded"
    ):
        if int(request.headers["content-length"]) > 65536:
            raise HTTPException(413, "Job metadata too large.")
        async with request.form() as data:
            yield data
        return
    base.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=base) as directory:
        try:
            form = await DiskParser(request, directory, count).parse()
        except MultiPartException as exc:
            raise HTTPException(
                400, "Invalid upload. Check the file count and try again."
            ) from exc
        try:
            yield form
        finally:
            await form.close()
