from backend.core.database import Store
from backend.jobs.runner import Runner, export


def test_expiry_and_save(tmp_path):
    r = Runner(tmp_path, Store(tmp_path))
    folder = r.base / "a" / "results"
    folder.mkdir(parents=True)
    f = folder / "name.txt"
    f.write_text("data")
    export([f], tmp_path)
    export([f], tmp_path)
    assert (tmp_path / "name (1).txt").read_text() == "data"
    r.jobs["a"] = {"expires": 0}
    r.readers["a"] = 1
    r.sweep()
    assert f.exists()
    r.readers["a"] = 0
    r.sweep()
    assert not f.exists()
