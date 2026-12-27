import mimetypes
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.core import names, system
from backend.main import create


def test_windows_names(monkeypatch):
    monkeypatch.setattr(names, "WINDOWS", True)
    assert names.clean('a<b>"c"|d?*.txt') == "a_b__c__d__.txt"
    assert names.clean("con.txt") == "_con.txt"
    assert names.clean("LPT1") == "_LPT1"
    assert names.clean("aux .tar.gz") == "_aux .tar.gz"
    assert names.clean("console.txt") == "console.txt"
    assert names.clean("com10.txt") == "com10.txt"


def test_mac_names_keep_their_characters(monkeypatch):
    monkeypatch.setattr(names, "WINDOWS", False)
    assert names.clean('Why "this"? <draft>.txt') == 'Why "this"? <draft>.txt'
    assert names.clean("con.txt") == "con.txt"


def test_scripts_keep_their_type_when_another_program_changed_it():
    mimetypes.add_type("text/plain", ".js")
    system.fix_types()
    assert mimetypes.guess_type("index.js")[0] == "text/javascript"


@pytest.mark.skipif(sys.platform != "win32", reason="needs Windows paths")
def test_long_paths(tmp_path):
    share = system.roomy(Path(r"\\server\share\folder"))
    assert str(share) == r"\\?\UNC\server\share\folder"
    assert system.roomy(system.roomy(tmp_path)) == system.roomy(tmp_path)
    deep = system.roomy(tmp_path / ("a" * 150) / ("b" * 150))
    deep.mkdir(parents=True)
    (deep / "file.txt").write_text("data")
    assert (deep / "file.txt").read_text() == "data"


def test_output_folder_cannot_be_temporary_storage(tmp_path):
    from test_files import F, complete, submit

    url = "http://127.0.0.1:8765"
    with TestClient(create(home=tmp_path), base_url=url) as c:
        c.headers.update(
            {"Origin": url, "x-workbench": c.get("/api/session").json()["token"]}
        )
        job = complete(c, submit(c, "image-converter", [F / "sky.jpg"]))
        for folder, code in ((tmp_path / "sessions/x", 400), (tmp_path / "out", 200)):
            c.post("/api/settings", json={"folder": str(folder)})
            assert c.post(f"/api/jobs/{job['id']}/save").status_code == code
    assert len(list((tmp_path / "out").iterdir())) == 1
    # Nothing from the session may stay behind after quitting.
    assert not (tmp_path / "sessions").exists()
