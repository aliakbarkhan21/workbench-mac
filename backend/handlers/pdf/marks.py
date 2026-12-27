"""Sort the PDFs from the picture for tools that take both."""

from backend.jobs.errors import BadInput

from .common import is_pdf
from .overlay import lettering, picture


def documents(paths):
    pdfs = [p for p in paths if is_pdf(p)]
    if not pdfs:
        raise BadInput("Add a PDF as well. Only pictures were found.")
    return pdfs, [p for p in paths if p not in pdfs]


def artwork(options, images, limits, bold=False):
    if options["mark"] == "image":
        if not images:
            raise BadInput(
                "Add a picture, such as your signature or logo, together with the PDF."
            )
        if len(images) > 1:
            raise BadInput("Add one picture only.")
        return picture(images[0], limits, options["opacity"])
    if images:
        raise BadInput("Choose Picture as the mark, or remove the picture file.")
    if not options["text"].strip():
        raise BadInput("Enter the text to place.")
    return lettering(options["text"], options["color"], options["opacity"], bold)
