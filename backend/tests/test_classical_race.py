"""Tests for the classical attacker and the honesty of the race.

The earlier build advanced a counter and reported it as a cracked key, so the
winner depended on where the secret happened to sit. These tests pin down that
the search is real and position-independent.
"""

from __future__ import annotations

import statistics

from app.classical.classical_sim import (
    ClassicalAttacker,
    estimated_sha256_seconds,
    expected_classical_queries,
)
from app.quantum.cipher import permute


def test_attacker_finds_the_true_preimage():
    n = 12
    for secret in (0, 1, 2067, 4095):
        digest = permute(secret, n)
        attacker = ClassicalAttacker(digest=digest, num_qubits=n, seed=7)
        state = attacker.advance(2**n)
        assert state.found is True
        # The reported key must BE the answer - this is the old MATCH bug.
        assert state.current_key == secret
        assert permute(state.current_key, n) == digest


def test_cost_does_not_depend_on_where_the_secret_sits():
    """Secret 0 used to be found in 1 query and the last secret never."""
    n = 10
    costs = []
    for secret in range(0, 2**n, 37):
        attacker = ClassicalAttacker(permute(secret, n), n, seed=secret)
        costs.append(attacker.advance(2**n).queries_used)

    assert min(costs) > 0
    # Averages out near N/2 rather than being decided by position.
    assert 0.6 <= statistics.mean(costs) / expected_classical_queries(n) <= 1.4


def test_search_visits_every_key_exactly_once():
    n = 8
    # A digest no key maps to, so the walk never stops early.
    attacker = ClassicalAttacker(digest=-1, num_qubits=n, seed=3)
    seen = {attacker.advance(1).current_key for _ in range(2**n)}
    assert len(seen) == 2**n


def test_advance_is_incremental():
    n = 10
    digest = permute(512, n)
    a = ClassicalAttacker(digest, n, seed=11)
    b = ClassicalAttacker(digest, n, seed=11)

    for _ in range(5):
        a.advance(10)
    assert a.state() == b.advance(50)


def test_attacker_never_runs_past_the_search_space():
    n = 6
    attacker = ClassicalAttacker(digest=-1, num_qubits=n, seed=1)
    state = attacker.advance(10 * 2**n)
    assert state.queries_used <= 2**n
    assert state.percent_searched <= 100.0


def test_grover_wins_the_query_race_by_a_square_root():
    """At k_opt Grover is done while the classical side has barely started."""
    n = 12
    k_opt = int((3.14159 / 4) * (2**n) ** 0.5)
    attacker = ClassicalAttacker(permute(2067, n), n, seed=5)
    state = attacker.advance(k_opt)  # same number of queries Grover spent

    assert state.found is False
    assert state.percent_searched < 5.0


def test_sha256_estimate_grows_with_password_length():
    """The old version saturated, so every long password looked identical."""
    seconds = [estimated_sha256_seconds(bits) for bits in (32, 64, 96)]
    assert seconds[0] < seconds[1] < seconds[2]
    assert all(s == s and s != float("inf") for s in seconds)
