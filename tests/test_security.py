from fastapi.testclient import TestClient

from backend.main import create


def test_local_only(tmp_path):
    c = TestClient(create(home=tmp_path), base_url="http://127.0.0.1:8765")
    assert c.get("/api/session").is_success
    for headers in [
        {"host": "localhost:8765"},
        {"origin": "https://example.org"},
        {"sec-fetch-site": "cross-site"},
    ]:
        assert c.get("/api/session", headers=headers).status_code == 403
    assert c.post("/api/jobs").status_code == 403


def test_preferences(tmp_path):
    c = TestClient(create(home=tmp_path), base_url="http://127.0.0.1:8765")
    assert c.get("/api/preferences").json()["settings"]["minutes"] == 60
    c.headers.update(
        {
            "origin": "http://127.0.0.1:8765",
            "x-workbench": c.get("/api/session").json()["token"],
        }
    )
    assert c.post("/api/settings", json={"minutes": 0}).status_code == 422
    assert (
        c.post("/api/settings", json={"minutes": 30}).json()["settings"]["minutes"]
        == 30
    )
