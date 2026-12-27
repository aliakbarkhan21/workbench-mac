import json

import pymupdf

from backend.handlers.files.common import plural
from backend.jobs.errors import BadInput

from .common import edit, open_pdf

KINDS = {
    pymupdf.PDF_WIDGET_TYPE_TEXT: "text",
    pymupdf.PDF_WIDGET_TYPE_CHECKBOX: "checkbox",
    pymupdf.PDF_WIDGET_TYPE_RADIOBUTTON: "radio",
    pymupdf.PDF_WIDGET_TYPE_COMBOBOX: "choice",
    pymupdf.PDF_WIDGET_TYPE_LISTBOX: "choice",
}
READ_ONLY = 1
MULTILINE = 1 << 12


def widgets(doc):
    for page in doc:
        for widget in page.widgets():
            if widget.field_type in KINDS and not (widget.field_flags or 0) & READ_ONLY:
                yield page, widget


def fields(doc):
    found = {}
    for page, w in widgets(doc):
        kind = KINDS[w.field_type]
        value = w.field_value
        if kind == "checkbox":
            value = value not in (False, None, "", "Off")
        field = found.setdefault(
            w.field_name,
            {
                "name": w.field_name,
                "label": (w.field_label or w.field_name or "Unnamed field"),
                "type": kind,
                "page": page.number + 1,
                "value": "" if value is None else value,
                "choices": [],
                "multiline": bool((w.field_flags or 0) & MULTILINE),
            },
        )
        if kind == "radio":
            state = w.on_state()
            if state and state not in field["choices"]:
                field["choices"].append(state)
            if value == state or value is True:
                field["value"] = state
            elif field["value"] in ("Off", False):
                field["value"] = ""
        elif kind == "choice" and not field["choices"]:
            field["choices"] = [
                c if isinstance(c, str) else c[-1] for c in w.choice_values or []
            ]
    return list(found.values())


def browse(path, name, limits):
    with open_pdf(path, limits) as doc:
        found = fields(doc)
    if not found:
        raise BadInput(
            "This PDF has no form fields to fill. Use Stamp and Sign to add text."
        )
    return {
        "note": f"{plural(len(found), 'field')} in this form.",
        "columns": [],
        "rows": [],
        "fields": found,
    }


def change(doc, options):
    try:
        values = json.loads(options["values"] or "{}")
        if not isinstance(values, dict):
            raise ValueError  # noqa: TRY004 - handled below
    except ValueError as exc:
        raise BadInput("The form values can't be read. Fill the form again.") from exc
    count = 0
    for _, w in widgets(doc):
        count += 1
        if w.field_name not in values:
            continue
        value = values[w.field_name]
        kind = KINDS[w.field_type]
        if kind == "radio":
            w.field_value = value == w.on_state()
        elif kind == "checkbox":
            w.field_value = value is True
        else:
            w.field_value = str(value)
        w.update()
        if kind == "radio" and w.field_value:
            # The group must hold the chosen state as a PDF name, not as text.
            _, state = doc.xref_get_key(w.xref, "AS")
            owner, parent = doc.xref_get_key(w.xref, "Parent")
            if state != "/Off" and owner == "xref":
                doc.xref_set_key(int(parent.split()[0]), "V", state)
    if not count:
        raise BadInput("This PDF has no form fields to fill.")
    catalog = doc.pdf_catalog()
    if doc.xref_get_key(catalog, "AcroForm/XFA")[0] != "null":
        # Some viewers would show this second, unfilled copy of the form instead.
        doc.xref_set_key(catalog, "AcroForm/XFA", "null")
    if options["flatten"]:
        doc.bake(annots=False, widgets=True)


run = edit("-filled", change)
