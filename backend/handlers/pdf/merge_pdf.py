import pikepdf

from backend.jobs.errors import BadInput


def run(paths, out, options, progress, limits, warn):
    with pikepdf.Pdf.new() as dest:
        for i, path in enumerate(paths):
            try:
                with pikepdf.open(path, attempt_recovery=False) as pdf:
                    if pdf.is_encrypted:
                        raise BadInput("Choose unlocked PDFs.")
                    if not len(pdf.pages):
                        raise BadInput("A PDF has no pages.")
                    if len(dest.pages) + len(pdf.pages) > limits["pages"]:
                        message = f"Skipped {path.name.split('_', 1)[1]} ({path.stat().st_size:,} bytes, {len(pdf.pages)} pages). Merge up to {limits['pages']:,} pages per batch."
                        if not warn:
                            raise BadInput(message)
                        warn(message)
                        continue
                    dest.pages.extend(pdf.pages)
            except pikepdf.PasswordError:
                raise BadInput("Unlock password-protected PDFs before merging.")
            except pikepdf.PdfError:
                raise BadInput("Invalid or damaged PDF. Check each input.")
            progress(85 * (i + 1) / len(paths))
        if not len(dest.pages):
            raise BadInput("No pages fit. Choose smaller PDFs.")
        dest.save(out / "merged.pdf")
    return ["merged.pdf"]
