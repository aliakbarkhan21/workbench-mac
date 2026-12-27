import re


def clean(name, limit=200):
    """Keep the real filename. Replace only what is unsafe in a path or misleading on screen."""
    name = re.sub(
        r"[\x00-\x1f\x7f-\x9f:\u200e\u200f\u2028-\u202e\u2066-\u2069\ud800-\udfff]",
        "_",
        name.replace("\\", "/").split("/")[-1],
    )
    name = name.lstrip(" ").rstrip(" .")
    if len(name.encode()) > limit:
        dot = name.rfind(".")
        end = name[dot:] if dot > 0 and len(name[dot:].encode()) <= 20 else ""
        room = limit - len(end.encode())
        name = name.encode()[:room].decode(errors="ignore").rstrip(" .") + end
    return name or "file"
