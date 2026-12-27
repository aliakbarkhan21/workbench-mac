from pathlib import PurePath

import pikepdf

from backend.handlers.files.common import original
from backend.jobs.errors import SafeError

from .common import is_pdf


def run(paths, out, options, progress, limits, warn):
    # Messages here are fixed sentences, because this tool handles a secret.
    path = paths[0]
    password = options["password"]
    adding = options["action"] == "add"
    if not is_pdf(path):
        raise SafeError("This is not a PDF.")
    if not password:
        raise SafeError("Enter the password.")
    if adding and password != options["repeat"]:
        raise SafeError("The two passwords don't match. Type them again.")
    if len(password.encode()) > 127:
        raise SafeError("This password is too long. Use up to 127 characters.")
    stem = PurePath(original(path)).stem
    try:
        with pikepdf.open(path, password="" if adding else password) as doc:
            if adding:
                if doc.is_encrypted:
                    raise SafeError(
                        "This PDF is already protected. Remove its password first."
                    )
                name = stem + "-protected.pdf"
                doc.save(
                    out / name,
                    encryption=pikepdf.Encryption(owner=password, user=password, R=6),
                )
            else:
                if not doc.is_encrypted:
                    raise SafeError("This PDF has no password.")
                name = stem + "-unlocked.pdf"
                doc.save(out / name, encryption=False)
    except pikepdf.PasswordError as exc:
        raise SafeError(
            "This PDF is already protected. Remove its password first."
            if adding
            else "This password doesn't open the PDF. Check it and try again."
        ) from exc
    except pikepdf.PdfError as exc:
        raise SafeError("This PDF is damaged. Download or copy it again.") from exc
    return [name]
