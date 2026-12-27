from fastapi.testclient import TestClient

from backend.core.presence import GRACE, LIMIT, STEP, Presence
from backend.main import create

LONG = round(LIMIT / STEP)
SHORT = round(GRACE / STEP)


def waits(presence, ticks):
    """Whether WorkBench quits after exactly this many quiet ticks."""
    return [presence.idle() for _ in range(ticks)] == [False] * (ticks - 1) + [True]


def close_tab(presence):
    presence.goodbye()
    presence.idle()
    presence.tabs -= 1


def test_quits_soon_after_the_last_tab_says_goodbye():
    assert GRACE == 30
    presence = Presence()
    presence.tabs = 2
    close_tab(presence)
    assert not any(presence.idle() for _ in range(LONG * 2))
    close_tab(presence)
    assert waits(presence, SHORT)


def test_a_tab_lost_without_a_goodbye_gets_the_long_wait():
    assert LIMIT == 600
    presence = Presence()
    presence.tabs = 1
    presence.idle()
    presence.tabs = 0
    assert waits(presence, LONG)


def test_reloading_a_page_forgets_its_goodbye():
    presence = Presence()
    presence.tabs = 1
    close_tab(presence)
    presence.tabs = 1
    for _ in range(LONG):
        presence.idle()
    presence.tabs = 0
    assert waits(presence, LONG)


def test_the_first_tab_gets_the_long_wait_to_open():
    assert waits(Presence(), LONG)


def test_a_job_that_finishes_unseen_keeps_its_result_for_the_long_wait():
    presence = Presence()
    presence.tabs = 1
    close_tab(presence)
    assert not any(presence.idle(working=True) for _ in range(LONG * 2))
    assert waits(presence, LONG)


def test_a_download_only_delays_the_short_wait():
    presence = Presence()
    presence.tabs = 1
    close_tab(presence)
    assert not any(presence.idle(reading=True) for _ in range(LONG * 2))
    assert waits(presence, SHORT)


def test_a_request_restarts_the_wait():
    presence = Presence()
    for _ in range(LONG - 1):
        presence.idle()
    presence.seen()
    assert waits(presence, LONG)


def test_only_workbench_pages_can_say_goodbye(tmp_path):
    c = TestClient(create(home=tmp_path), base_url="http://127.0.0.1:8765")
    assert c.post("/api/goodbye").status_code == 403
    token = c.get("/api/session").json()["token"]
    headers = {"origin": "http://127.0.0.1:8765", "x-workbench": token}
    assert c.post("/api/goodbye", headers=headers).is_success
