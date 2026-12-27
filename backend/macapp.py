"""Build WorkBench.app, which starts the server without a Terminal window."""

import plistlib
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def script(root=ROOT):
    path = str(root).replace("\\", "\\\\").replace('"', '\\"')
    return f'''try
	do shell script "cd " & quoted form of "{path}" & " && exec .venv/bin/python -m backend.launcher --background"
on error reason
	activate
	display alert "WorkBench could not start" message reason as critical
end try
'''


def add_icon(app):
    contents = app / "Contents"
    shutil.copyfile(
        ROOT / "assets/WorkBench.icns", contents / "Resources/WorkBench.icns"
    )
    path = contents / "Info.plist"
    info = plistlib.loads(path.read_bytes())
    # macOS prefers a named catalog icon over the file, so drop the default one.
    info.pop("CFBundleIconName", None)
    info["CFBundleIconFile"] = "WorkBench"
    path.write_bytes(plistlib.dumps(info))
    # Changing the bundle breaks the signature from osacompile.
    subprocess.run(
        ["/usr/bin/codesign", "--force", "--sign", "-", str(app)],
        check=True,
        capture_output=True,
    )


def build(root=ROOT):
    app = root / "WorkBench.app"
    if app.exists():
        shutil.rmtree(app)
    subprocess.run(
        ["/usr/bin/osacompile", "-o", str(app), "-"],
        input=script(root).encode(),
        check=True,
    )
    add_icon(app)
    return app


if __name__ == "__main__":
    print(f"Created {build()}")
