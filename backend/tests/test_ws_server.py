"""The WebSocket endpoint over a real socket: origins, cancellation, slots.

Each test talks to a uvicorn instance started here on a free port, because what
matters is how the server reacts to a real client going away.
"""

from __future__ import annotations

import gc
import json
import threading
import time
from contextlib import ExitStack

import pytest
import uvicorn
from websockets.exceptions import InvalidStatus
from websockets.sync.client import connect

from app import main

SMALL_CRACK = {"password": "7", "playback_delay_ms": 0}
# 16 qubits and 400 iterations: far longer than any limit used below.
HUGE_CRACK = {
    "password": "zz",
    "charset": "FULL_ASCII_EXTRAPOLATED",
    "over_rotate": True,
    "playback_delay_ms": 0,
}


@pytest.fixture(scope="module")
def port():
    config = uvicorn.Config(main.app, host="127.0.0.1", port=0, log_config=None)
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    _wait_until(lambda: server.started, 10)
    yield server.servers[0].sockets[0].getsockname()[1]
    server.should_exit = True
    thread.join(10)


@pytest.fixture
def open_socket(port):
    """Open client sockets, closing whatever is left when the test ends."""
    url = f"ws://127.0.0.1:{port}/ws/crack"
    with ExitStack() as sockets:
        yield lambda origin=None: sockets.enter_context(
            connect(url, origin=origin, proxy=None)
        )


def _wait_until(condition, timeout: float) -> None:
    deadline = time.monotonic() + timeout
    while not condition():
        assert time.monotonic() < deadline, f"condition not met within {timeout} s"
        time.sleep(0.01)


def _send(ws, payload: dict) -> None:
    ws.send(json.dumps(payload))


def _receive(ws) -> dict:
    return json.loads(ws.recv(timeout=30))


def _receive_until_final(ws) -> dict:
    while not (frame := _receive(ws))["is_final"]:
        pass
    return frame


class _SlotSpy:
    """Counts simulations that are really running on a thread."""

    def __init__(self, monkeypatch, before_run=lambda: None) -> None:
        self.started = self.active = self.peak = 0
        self._lock = threading.Lock()
        self._before_run = before_run
        for name in ("run_grover_simulation", "measure_at"):
            monkeypatch.setattr(main, name, self._wrap(getattr(main, name)))

    def _wrap(self, func):
        def wrapped(*args):
            with self._lock:
                self.started += 1
                self.active += 1
                self.peak = max(self.peak, self.active)
            try:
                self._before_run()
                return func(*args)
            finally:
                with self._lock:
                    self.active -= 1

        return wrapped


def test_foreign_origin_is_refused_before_the_handshake(open_socket):
    with pytest.raises(InvalidStatus) as refused:
        open_socket(origin="https://evil.example")
    assert refused.value.response.status_code == 403


@pytest.mark.parametrize("origin", [*main.ALLOWED_ORIGINS, None])
def test_allowed_and_missing_origins_are_accepted(open_socket, origin):
    ws = open_socket(origin=origin)
    _send(ws, SMALL_CRACK)
    assert _receive_until_final(ws)["circuit_metrics"] is not None


def test_requests_sent_during_a_run_are_answered_afterwards_in_order(open_socket):
    ws = open_socket()
    _send(ws, SMALL_CRACK)
    for iteration in (1, 2):
        _send(ws, {"action": "measure", "password": "7", "iteration": iteration})

    assert _receive_until_final(ws)["circuit_metrics"] is not None
    answers = [_receive(ws) for _ in range(2)]
    assert [a["type"] for a in answers] == ["measurement"] * 2
    assert [a["iteration"] for a in answers] == [1, 2]


def test_disconnect_stops_the_simulation_and_frees_its_slot(open_socket, monkeypatch, caplog):
    spy = _SlotSpy(monkeypatch)
    clients = [open_socket() for _ in range(main.MAX_CONCURRENT_SIMULATIONS)]
    for ws in clients:
        _send(ws, HUGE_CRACK)
    for ws in clients:
        assert _receive(ws)["iteration"] == 0
    assert spy.active == main.MAX_CONCURRENT_SIMULATIONS

    for ws in clients:
        ws.close()
    _wait_until(lambda: spy.active == 0, 10)

    ws = open_socket()
    _send(ws, SMALL_CRACK)
    _receive_until_final(ws)
    gc.collect()  # asyncio reports unretrieved exceptions when they are collected
    assert [r.getMessage() for r in caplog.records if r.levelname == "ERROR"] == []


def test_never_more_than_the_allowed_simulations_at_once(open_socket, monkeypatch):
    spy = _SlotSpy(monkeypatch, before_run=lambda: time.sleep(0.2))
    clients = [open_socket() for _ in range(5)]
    for ws in clients[:3]:
        _send(ws, SMALL_CRACK)
    for ws in clients[3:]:
        _send(ws, {"action": "measure", "password": "7", "iteration": 1})

    for ws in clients[:3]:
        assert _receive_until_final(ws)["circuit_metrics"] is not None
    for ws in clients[3:]:
        assert _receive(ws)["type"] == "measurement"
    assert spy.started == 5
    assert spy.peak == main.MAX_CONCURRENT_SIMULATIONS == 2


def test_a_waiting_client_leaves_the_queue_when_it_disconnects(open_socket, monkeypatch):
    gate = threading.Event()
    spy = _SlotSpy(monkeypatch, before_run=lambda: gate.wait(30))
    futures = []
    submit = main._submit_simulation
    monkeypatch.setattr(
        main, "_submit_simulation", lambda *a: futures.append(submit(*a)) or futures[-1]
    )

    running = [open_socket() for _ in range(main.MAX_CONCURRENT_SIMULATIONS)]
    waiting = open_socket()
    try:
        for ws in running:
            _send(ws, SMALL_CRACK)
        _wait_until(lambda: spy.active == len(running), 10)
        _send(waiting, SMALL_CRACK)
        _wait_until(lambda: len(futures) == len(running) + 1, 10)
        waiting.close()
        _wait_until(futures[-1].cancelled, 10)
    finally:
        gate.set()

    for ws in running:
        _receive_until_final(ws)
    # Slots are handed out in order, so this one runs after any stale entry would.
    ws = open_socket()
    _send(ws, SMALL_CRACK)
    _receive_until_final(ws)
    assert spy.started == len(running) + 1
