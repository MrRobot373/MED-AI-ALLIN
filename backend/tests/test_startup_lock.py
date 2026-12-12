"""Several server processes starting together must take turns to migrate and set up the database."""

import threading
import time

from app.main import bootstrap, startup_lock


def test_startup_lock_lets_one_starter_in_at_a_time():
    order: list[str] = []
    entered = threading.Event()

    def first():
        with startup_lock():
            entered.set()
            order.append("first in")
            time.sleep(0.4)
            order.append("first out")

    def second():
        entered.wait()
        with startup_lock():
            order.append("second in")

    a, b = threading.Thread(target=first), threading.Thread(target=second)
    a.start()
    b.start()
    a.join(5)
    b.join(5)
    assert order == ["first in", "first out", "second in"]


def test_set_up_twice_in_a_row_is_harmless():
    with startup_lock():
        bootstrap()
    with startup_lock():
        bootstrap()
