"""Decode one selected file in a bounded worker. Never persist inspection data."""

import base64
import json
import sys
from io import BytesIO
from pathlib import Path

from PIL import ExifTags, Image

from .pipeline import load, message, setup


def describe(path, limits):
    with load(path, limits) as image:
        info = {"width": image.width, "height": image.height}
        image.thumbnail((1560, 1560))
        buf = BytesIO()
        image.save(buf, "WEBP", quality=90, icc_profile=image.info.get("icc_profile"))
        info["preview"] = (
            "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()
        )
    with Image.open(path) as raw:
        exif = raw.getexif()
        fields = {
            "Format": raw.format,
            "Color profile": "Embedded" if raw.info.get("icc_profile") else "None",
            "GPS location": "Present" if exif.get_ifd(34853) else "No EXIF GPS",
        }
        for tags in (exif, exif.get_ifd(34665)):
            for key, value in tags.items():
                if key in (34665, 34853, 37500, 40965) or isinstance(value, bytes):
                    continue
                if len(fields) < 70:
                    fields[ExifTags.TAGS.get(key, str(key))] = str(value)[:250]
        if raw.info.get("xmp"):
            fields["XMP"] = "Present"
        if raw.info.get("comment"):
            fields["Comment"] = "Present"
        if raw.format == "PNG":
            for name, value in list(raw.text.items())[:30]:
                fields["PNG · " + name[:80]] = value[:250]
        info["metadata"] = fields
    return info


if __name__ == "__main__":
    payload = json.load(sys.stdin)
    try:
        setup(payload["limits"])
        result = describe(Path(payload["path"]), payload["limits"])
    except Exception as e:  # noqa: BLE001 - sanitize codec errors before sending to the parent
        result = {"detail": message(e, payload["limits"])}
    print(json.dumps(result))
